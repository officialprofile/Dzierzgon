// Birds of prey, ravens, storks and small birds: a sculpted body and wings made of single, overlapping feathers.
import * as T from 'three';
import {sculpting, finish, embody, bead} from './creature.js';
import {horn} from './quadruped.js';
import {LIGHT, AIR} from './shading.js';
import {caster, OTHERS} from './shadows.js';

const {sin, cos, PI, max, min, abs, round} = Math, lerp = T.MathUtils.lerp, smooth = T.MathUtils.smoothstep;

// All sizes in metres.
export const BIRDS = {
  // The white-tailed eagle: wings like planks, a big yellow beak, a pale head and a short white tail.
  eagle: {arm: .46, hand: .18, primary: [.38, .41, .44, .47, .49, .5, .5, .49, .46, .4], secondary: .38, width: .092, tail: .25, body: 2.25, fingers: 1, hooked: 1.55, horn: '#d9b45a', legs: 1.2, flat: .88, iris: '#cfae5c', nape: '#a08c70',
    back: '#54422f', dark: '#231b14', pale: '#59452f', bar: '#3a2d20', hood: '#8b7558', cere: '#d9a93a', bars: .2, fan: '#ece7dc'},
  buzzard: {arm: .24, hand: .1, primary: [.19, .205, .22, .24, .26, .275, .285, .28, .26, .22], secondary: .2, width: .05, tail: .2, body: 1.3, fingers: .7, hooked: .95, legs: 1.1, iris: '#6d4a22',
    back: '#4f3c2a', dark: '#241a12', pale: '#cdb795', bar: '#6a4f35', hood: '#4a3826', cere: '#d9b23a', bars: .55},
  // neck: how much longer it is than that of a raven, in metres; shin: the legs likewise.
  stork: {arm: .42, hand: .16, primary: [.3, .32, .35, .38, .41, .44, .45, .45, .42, .36], secondary: .3, width: .078, tail: .2, body: 1.9, fingers: .9, neck: .3, shin: .42, bill: ['#c8452c', .19], slim: .72,
    back: '#e9e5da', dark: '#17171a', pale: '#eeebe2', bar: '#dcd7cb', hood: '#ece8de', cere: '#d1482e', bars: 0, flight: '#16161a'},
  crane: {arm: .43, hand: .16, primary: [.31, .33, .36, .39, .42, .44, .45, .45, .42, .36], secondary: .36, width: .08, tail: .22, body: 2, fingers: .9, neck: .38, shin: .46, bill: ['#7c7662', .11], slim: .66,
    back: '#8d9296', dark: '#2a2c30', pale: '#989da0', bar: '#7f8488', hood: '#2a2b2f', cere: '#3a3a38', bars: 0, flight: '#33363b', stripe: '#e4e2dc'},
  raven: {arm: .23, hand: .1, primary: [.19, .2, .22, .24, .27, .29, .3, .29, .27, .22], secondary: .18, width: .048, tail: .24, body: 1.35, fingers: .6,
    back: '#14151a', dark: '#0b0b0e', pale: '#17181d', bar: '#101014', hood: '#121318', cere: '#15161a', bars: 0, beak: 1.7},
  // Small birds of the fields and gardens.
  jay: {arm: .1, hand: .045, primary: [.085, .09, .1, .11, .12, .128, .132, .13, .12, .1], secondary: .09, width: .026, tail: .14, body: .64, fingers: .4,
    back: '#9a7566', dark: '#17161a', pale: '#b08b7b', bar: '#5a453c', hood: '#a07c6c', cere: '#3a2f2a', bars: 0, beak: 1, cover: '#3f6ea8', flight: '#2b292e', fan: '#1b1a1e'},
  yellowhammer: {arm: .056, hand: .026, primary: [.047, .052, .057, .062, .067, .071, .073, .071, .066, .056], secondary: .047, width: .0145, tail: .074, body: .34,
    back: '#7d5a38', dark: '#33261a', pale: '#cfae35', bar: '#8a4a26', hood: '#e0c03a', cere: '#b08a6a', bars: 0, beak: .7, flanks: '#a07a35'},
  wagtail: {arm: .054, hand: .026, primary: [.045, .05, .055, .06, .065, .069, .071, .069, .064, .054], secondary: .046, width: .0135, tail: .088, body: .32,
    back: '#8c9196', dark: '#1b1b1e', pale: '#e8e8e4', bar: '#b9bcbd', hood: '#1a1a1d', cere: '#2a2a2c', bars: 0, beak: .8, cheek: true, fan: '#222226'}
};

function* bodyShape(b) {
  // long: a longer neck moves the head on; slim: how thin it is.
  const k = b.body, long = (b.neck || 0) / k, slim = b.slim || 1, bones = [{name: 'body', parent: null, at: [0, 0, 0]}, {name: 'neck', parent: 'body', at: [0, .012 * k, .1 * k]}, {name: 'head', parent: 'neck', at: [0, .022 * k, (.15 + long) * k]}];
  const P = (bone, tag, a, c, r, s) => ({bone, tag, a: a.map(v => v * k), b: c?.map(v => v * k), r: r.map(v => v * k), s});
  const parts = [
    P('body', 'back', [0, .004, .06], [0, 0, -.07], [.05, .036], [1, .92, 1]), P('body', 'back', [0, 0, -.06], [0, .002, -.155], [.036, .013], [1.05, .8, 1]),
    P('body', 'chest', [0, -.012, .075], [0, -.012, .01], [.045, .04], [1, 1, 1]),
    P('neck', 'neck', [0, .006, .095], [0, .018, .145 + long], [.041 * (long ? .8 : 1), .034 * (long ? slim * .62 : 1)]), P('head', 'head', [0, .024, .158 + long], [0, .022, (b.hooked ? .186 : .178) + long], [.0335 * slim, .027 * slim], [.92, b.flat || .95, 1])
  ];
  return {bones, parts, ...yield* sculpting({bones, parts, cell: .0052 * k, blend: .011 * k, paint(p, n, tag) {
    const [x, y, z] = p.map(v => v / k);
    // A crane has a black throat, a white stripe behind the eye and a red crown.
    if (b.stripe && tag === 'head' && y > .038) return ['#a83226', .2];
    if (b.stripe && (tag === 'neck' || tag === 'head') && z > .16) return [n[1] > .1 || abs(x) > .012 && y > .012 ? b.stripe : b.hood, .35];
    if (b.stripe && tag === 'neck') return [z < .13 ? b.pale : b.hood, .5];
    // A wagtail has a white face under its black cap.
    if (b.cheek && tag === 'head' && z > .155 && y > .006 && y < .036) return [b.pale, .3];
    if (b.flanks && tag === 'chest' && abs(x) > .024) return [b.flanks, .6];
    // Pale feathers over the crown and the nape of an eagle.
    if (b.nape && (tag === 'neck' || tag === 'head')) {
      const t = smooth(n[1] + (.16 - z) * 7 + sin(x * 400 + z * 300) * .15, .1, .8) * smooth(z, .07, .1);
      return ['#' + new T.Color(b.hood).lerp(new T.Color(b.nape), t).getHexString(), .75];
    }
    if (tag === 'head') {
      // Dark hood with a moustache, white cheeks and throat.
      const moustache = z > .166 && z < .181 && y > -.004 && abs(x) > .012, cheek = b.bars === 1 && y < .024 && !moustache && (y < .012 || z < .168);
      return [cheek ? b.pale : b.hood, .35];
    }
    if (tag === 'neck') return [b.bars === 1 && y < .012 ? b.pale : b.hood, .7];
    if (n[1] > .05 && y > -.006) return [b.back, .6];
    // Fine bars across the breast.
    return [b.bars === 1 && z < .075 && sin(z * 620 + abs(x) * 160) > .55 ? b.bar : b.pale, .6];
  }})};
}

// One feather: root at the origin, tip along -z, unit length and width, slightly cupped.
function featherShape() {
  const p = [], uv = [], index = [], rows = 8;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, w = min(1, .45 + t * 3) * Math.sqrt(max(0, 1 - max(0, (t - .72) / .28) ** 2)) * .5;
    for (const [j, x] of [-1, -.12, 1].entries()) {
      p.push(x * w * (x < 0 ? .75 : 1.15), (abs(x) > .5 ? -.02 : .03) * (1 - t * .5) - t * t * .03, -t);
      uv.push(x, t);
      if (i && j) { const q = i * 3 + j; index.push(q - 4, q - 1, q - 3, q - 3, q - 1, q); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const shapes = new Map();
let feather;

export function* shapingBird(kind) {
  if (!shapes.has(kind)) shapes.set(kind, yield* bodyShape(BIRDS[kind]));
  return shapes.get(kind);
}

export function bird(kind, uniforms, {shadow = false} = {}) {
  const b = BIRDS[kind];
  const shape = finish(shapingBird(kind));
  feather ??= featherShape();
  const k = b.body, it = embody(shape, uniforms, {shells: 5, hair: .006 * k, density: 420 / k, shadow}), {joints: J, root} = it;
  const tilt = new T.Group();                                    // everything hangs on one tilting frame
  root.add(tilt);
  tilt.add(J.body);

  if (b.hooked) {
    // A deep beak bent down at the tip, with a wax-coloured root; the brow shades the eye.
    const h = b.hooked, at = (y, z) => [0, y * k, z * k], beak = horn([at(-.001, .044), at(.0005, .059), at(-.004, .059 + .012 * h), at(-.017 * h, .059 + .0145 * h)], [.0125 * k * h, .001 * k], b.horn || '#23242a', uniforms), cere = bead(uniforms, .0125 * k * h, b.cere, [.8, .95, .9]);
    beak.scale.x = .72;
    cere.position.set(0, -.0008 * k, .0535 * k);
    J.head.add(beak, cere);
  } else {
    const long = b.bill ? b.bill[1] : .034 * k * (b.beak || 1), beak = bead(uniforms, 1, b.bill ? b.bill[0] : '#1c1d20'), g = beak.geometry = new T.ConeGeometry(.0105 * k * (b.slim || 1), long, 9, 5).translate(0, long / 2, 0).rotateX(PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - max(0, p.getZ(i) / long) ** 2 * .008 * k);      // bent a little
    g.computeVertexNormals();
    beak.position.set(0, -.002 * k, (b.bill ? .036 : .045) * k);
    J.head.add(beak);
  }
  for (const s of [1, -1]) {
    const x = (b.hooked ? .0262 : .0268) * (b.slim || 1), eye = bead(uniforms, .0074 * k, b.iris || '#0a0706');
    eye.position.set(s * x * k, .0085 * k, .0275 * k);
    if (b.hooked) {
      const ring = bead(uniforms, .0082 * k, b.iris ? '#1c130c' : b.cere), brow = bead(uniforms, .0115 * k, b.hood, [.55, .42, 1.25]);
      ring.position.set(s * (x - .0014) * k, .0082 * k, .0272 * k);
      brow.position.set(s * (x + .0005) * k, .0155 * k, .0285 * k);
      brow.rotation.set(.22, s * -.25, 0);
      J.head.add(ring, brow);
    }
    if (b.iris) { const pupil = bead(uniforms, .0046 * k, '#040302'); pupil.position.set(s * (x + .0032) * k, .0085 * k, .029 * k); J.head.add(pupil); }
    J.head.add(eye);
  }
  const shin = (b.shin || 0) / k, tall = b.legs || 1, legs = [1, -1].map(s => {
    const leg = new T.Group(), skin = new T.Color(b.cere).multiplyScalar(.62);
    const thigh = bead(uniforms, .017 * k, b.pale, [1, 1.7, 1]), shank = bead(uniforms, .0058 * k * (shin ? .8 : 1), skin, [1, 4.2 + shin / .0093, 1]);
    thigh.position.y = -.012 * k;
    shank.position.y = (-.048 - shin / 2) * k;
    leg.add(thigh, shank);
    for (const a of [-.5, 0, .5, PI]) {
      const toe = bead(uniforms, .0045 * k, skin, [1, .8, 4]);
      toe.position.set(sin(a) * .015 * k, (-.071 - shin) * k, cos(a) * .015 * k);
      toe.rotation.y = a;
      leg.add(toe);
    }
    leg.position.set(s * .021 * k, -.03 * k, -.035 * k);
    leg.scale.setScalar(tall);
    J.body.add(leg);
    return leg;
  });

  // ---- feathers ----
  const items = [], wings = [1, -1].map(s => {
    const shoulder = new T.Object3D(), arm = new T.Object3D(), hand = new T.Object3D();
    shoulder.position.set(s * .03 * k, .024 * k, .062 * k);
    shoulder.add(arm);
    hand.position.set(s * b.arm, 0, 0);
    arm.add(hand);
    J.body.add(shoulder);
    const put = (parent, at, length, width, fan, folded, level, row, i) => {
      const o = new T.Object3D();
      parent.add(o);
      items.push({o, s, at, length, width, fan, folded, level, row, i, hand: folded < 1});
    };
    const n = 11, W = b.width;
    for (let i = 0; i < n; i++) put(arm, [(i + .3) / n * b.arm, 0, -.012 * k], b.secondary * (1 + .12 * (1 - i / n)), W * 1.25, .06 + .16 * i / n, 1.2, 0, 0, i);
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      put(hand, [t * b.hand, 0, -.006 * k * (1 - t)], b.primary[i], W * (b.fingers ? 1.05 - .25 * t : 1.05 - .35 * t), lerp(.2, 1.36, t ** .85), .04 + .03 * t, .0012 * k * (1 - t), 1, i);
    }
    // Three rows of coverts over the quills, and the leading edge.
    for (const [row, from, share, wide] of [[2, -.004, .56, 1.15], [3, .006, .36, 1], [4, .014, .22, .9]]) {
      for (let i = 0; i < 12; i++) put(arm, [(i + .2) / 12 * b.arm, .004 * k * (row - 1), from * k], b.secondary * share, W * wide, .1 + .14 * i / 12, 1.2, .003 * k * (row - 1), row, i);
      for (let i = 0; i < 8; i++) { const t = i / 7; put(hand, [t * b.hand * .95, .0035 * k * (row - 1), (from + .002) * k * (1 - t * .6)], b.primary[i] * share * .72, W * wide * .85, lerp(.22, 1.3, t), .05, .003 * k * (row - 1), row, i); }
    }
    return {s, shoulder, arm, hand};
  });
  const fan = new T.Object3D();
  fan.position.set(0, .003 * k, -.12 * k);
  J.body.add(fan);
  for (let i = 0; i < 12; i++) {
    const o = new T.Object3D(), c = (i - 5.5) / 5.5;
    fan.add(o);
    items.push({o, tail: c, length: b.tail * (1 - .1 * abs(c)), width: b.width * 1.05, row: 5, i, s: 1});
  }
  const looks = new Float32Array(items.length * 4), g = feather.clone();
  items.forEach((f, i) => looks.set([f.row, f.i, (i * .618) % 1, f.length], i * 4));
  g.setAttribute('kind', new T.InstancedBufferAttribute(looks, 4));
  const colours = Object.fromEntries(['back', 'dark', 'pale', 'bar', 'cover', 'fan', 'flight'].map(c => [c, {value: new T.Color(b[c] || b.back)}]));
  const plumage = new T.InstancedMesh(g, new T.ShaderMaterial({side: T.DoubleSide, uniforms: {...uniforms, ...it.own, ...colours, barred: {value: b.bars}, size: {value: k}},
    vertexShader: `attribute vec4 kind; varying vec2 vUv; varying vec3 vN, vWorld; varying vec4 vKind; varying float vHand;
      void main(){ vUv = uv; vKind = kind; vHand = sign(determinant(mat3(instanceMatrix))); vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vec4 p = instanceMatrix * vec4(position, 1.); vWorld = (modelMatrix * p).xyz; gl_Position = projectionMatrix * modelViewMatrix * p; }`,
    fragmentShader: `${LIGHT} ${AIR}
      uniform vec3 back, dark, pale, bar, cover, fan, flight; uniform float lit, barred, size; varying vec2 vUv; varying vec3 vN, vWorld; varying vec4 vKind; varying float vHand;
      void main(){
        vec3 view = normalize(cameraPosition - vWorld), n = normalize(vN);
        // Feathers of the right wing are mirrored.
        bool top = gl_FrontFacing != (vHand > 0.);
        n = dot(n, view) < 0. ? -n : n;
        float along = vUv.y * vKind.w / size, quill = 1. - smoothstep(.02, .09, abs(vUv.x + .12));
        float stripes = smoothstep(-.1, .5, sin(along * 420. + abs(vUv.x) * 1.4)), edge = smoothstep(.62, 1., max(abs(vUv.x), vUv.y * .98));
        vec3 upper = mix(back, dark, vKind.x == 1. ? smoothstep(.1, .8, vUv.y) * .85 : vKind.x == 5. ? stripes * .5 : vKind.x == 0. ? .25 + .3 * vUv.y : 0.);
        if (vKind.x > 1.5 && vKind.x < 4.5) upper = cover;
        ${b.fan ? 'if (vKind.x > 4.5) upper = fan;' : ''}
        ${b.flight ? 'if (vKind.x < 1.5) upper = flight;' : ''}
        upper = mix(upper, dark, .3 * quill);
        upper = mix(upper, ${b.flight || b.cover ? 'upper' : 'back'} * 1.7, edge * (vKind.x > 1.5 && vKind.x < 4.5 ? .55 : .25));
        vec3 lower = mix(pale * .92, bar, stripes * barred * .62);
        lower = mix(lower, dark, vKind.x == 1. ? smoothstep(.7, 1., vUv.y) * .8 : 0.);
        ${b.fan ? 'if (vKind.x > 4.5) lower = fan * .95;' : ''}
        ${b.flight ? 'if (vKind.x < 1.5) lower = flight * 1.1;' : ''}
        vec3 base = (top ? upper : lower) * (.85 + .3 * vKind.z);
        base *= 1. - .1 * step(.0, sin(vUv.x * 60. + vUv.y * 90.));
        float direct = dot(n, sunDir), through = max(dot(-n, sunDir), 0.) * .35;
        vec3 color = base * (sunColor * lit * (max(direct, 0.) + through) + ambient() * (.6 + .4 * n.y));
        color += sunColor * lit * pow(max(dot(reflect(-view, n), sunDir), 0.), 18.) * .04;
        gl_FragColor = vec4(air(color, vWorld), 1.);
        #include <colorspace_fragment>
      }`}), items.length);
  plumage.frustumCulled = false;
  root.add(plumage);
  if (shadow) {
    const cast = new T.InstancedMesh(g, caster, items.length);
    cast.frustumCulled = false;
    cast.instanceMatrix = plumage.instanceMatrix;
    cast.layers.set(OTHERS);
    root.add(cast);
  }

  // ---- flight ----
  let phase = Math.random() * 6, beat = 0, fold = 0, perched = 0, clock = Math.random() * 60, spread = 0;
  // Standing: how far the body rises, and the height that brings the toes to the ground.
  // BACK: how far the hand of a closed wing turns to lie along the body.
  const BACK = 1.31, RISE = shin ? .3 : .5, stand = .03 * cos(RISE) + .035 * sin(RISE) + (.0745 + shin) * tall;
  const M = new T.Matrix4(), inverse = new T.Matrix4();
  function update(dt, {dive = 0, climb = 0, bank = 0, hover = 0, perch = 0, rate = 1, glide = .35, stride = 0, peck = 0}) {
    clock += dt;
    perched += (perch - perched) * min(1, dt * 4);
    const effort = max(hover, climb, sin(clock * .5) > glide ? .75 : .04) * (1 - dive) * (1 - perched);
    beat += (effort - beat) * min(1, dt * 3.5);
    fold += (max(dive * .62, perched) - fold) * min(1, dt * 4.5);
    spread += (max(hover, abs(bank) * .7, .12) - spread) * min(1, dt * 4);
    phase += dt * rate * (9 + 8 * hover + 3 * climb) * (1 - perched);
    // The downstroke is stretched and strong; on the upstroke the wrist folds.
    const up = sin(phase), stroke = (up > 0 ? up : up * .85) * beat, wrist = max(0, cos(phase)) * beat;
    const tuck = 1 - .45 * perched;
    for (const {s, shoulder, arm, hand} of wings) {
      // Folded, the wings lie along the flanks like a roof.
      shoulder.rotation.set(perched * .1, 0, -s * perched * 1.02);
      hand.position.x = s * b.arm * tuck;
      shoulder.position.x = s * (.03 + .012 * perched) * k;
      const lift = .1 + stroke * .72 + sin(clock * 1.7) * .015 - fold * .12;
      arm.rotation.set(-.05 - hover * .3 + cos(phase) * beat * .22, s * (-.2 + wrist * .25 + fold * 1.42), s * lift * (1 - perched), 'YXZ');
      hand.rotation.set(0, s * (.24 + wrist * .55 - fold * 1.42 - spread * .12 + perched * BACK), s * (-.12 - wrist * .35 + stroke * .25 - fold * .05), 'YXZ');
    }
    fan.rotation.set(.04 + hover * .45 - climb * .1 + perched * .3, 0, -bank * .35, 'YXZ');
    const bend = min(1, fold);
    for (const f of items) {
      const o = f.o;
      if (f.tail !== undefined) {
        o.position.set(f.tail * .007 * k, .002 * k * (1 - abs(f.tail)), 0);
        o.rotation.set(0, -f.tail * lerp(.13, .62, spread) * (1 - perched * .5), 0);
      } else {
        o.position.set(f.s * f.at[0] * tuck, f.at[1] + f.level, f.at[2]);
        // Feathers slide together as the wing closes; loaded tips bend up.
        o.rotation.set((f.row === 1 ? .1 * stroke : 0) + .05 + (f.row > 1 ? .07 * (f.row - 1) * .35 : 0), -f.s * (lerp(f.fan * (1 - .12 * wrist), f.folded, bend) + (f.hand ? perched * BACK : 0)), f.s * -.08, 'YXZ');
      }
      // The quills of a closed wing slide under the coverts.
      const long = f.length * (f.row === 1 ? 1 - .12 * perched : 1);
      o.scale.set(f.width * f.s, long * .5, long);
    }
    // Long necks stand upright and reach down to the ground for food.
    J.neck.rotation.set(perched * (shin ? lerp(-.95, .95, peck) : -.35) - hover * .2, 0, 0);
    J.head.rotation.set(perched * (shin ? lerp(RISE + .85, .2, peck) : RISE + .4) + hover * .45, sin(clock * .47) * (perched * .9 + .12) * (sin(clock * .21) > 0 ? 1 : .3), -bank * .5);
    tilt.rotation.set(-hover * .62 - perched * RISE, 0, 0);
    tilt.position.y = -stroke * .02 * k + perched * stand * k;
    for (const [i, leg] of legs.entries()) leg.rotation.set(lerp(1.35 - hover * .7, RISE + (i ? -1 : 1) * .38 * sin(stride), perched), 0, (i ? -1 : 1) * .06);
    root.updateMatrixWorld(true);
    inverse.copy(root.matrixWorld).invert();
    items.forEach((f, i) => plumage.setMatrixAt(i, M.multiplyMatrices(inverse, f.o.matrixWorld)));
    plumage.instanceMatrix.needsUpdate = true;
  }
  return {...it, update, plumage, dispose() { it.dispose(); g.dispose(); plumage.dispose(); plumage.material.dispose(); }};
}
