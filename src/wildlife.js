// Animals that now and then show up where they really live.
import * as T from 'three';
import {quadruped, shaping, SPEC} from './quadruped.js';
import {bird, shapingBird} from './bird.js';

// group: how many live together; weight: how often they turn up; calls: how often one is heard then, from 0 to 1, the others come silently;
// months: when they are here; soars, hops, strides: how a bird moves (strides: it walks about on long legs).
export const SPECIES = {
  roe: {n: 'Sarna', latin: 'Capreolus capreolus', weight: 4, group: [1, 4],
    at: e => e.field || e.grass || e.forest,
    d: 'Na polach Powiśla żyje też sarna polna, która zimą zbiera się w stada zwane rudlami i nocuje pod gołym niebem.'},
  deer: {n: 'Jeleń szlachetny', latin: 'Cervus elaphus', weight: 1, group: [1, 3],
    at: e => e.forest,
    d: 'We wrześniu, podczas rykowiska, ryk byków niesie się po lasach. Poroże zrzuca co roku na przełomie zimy i wiosny.'},
  boar: {n: 'Dzik', latin: 'Sus scrofa', weight: 1.4, group: [2, 5],
    at: e => e.forest || e.reed || e.maize,
    d: 'Ryje w ściółce i na łąkach w poszukiwaniu korzeni i pędraków. Lochy z młodymi chodzą w watahach, stare odyńce samotnie.'},
  fox: {n: 'Lis rudy', latin: 'Vulpes vulpes', weight: 1.6, group: [1, 1],
    at: e => !e.water && !e.town,
    d: 'Poluje głównie na norniki: nasłuchuje, a potem skacze na nie z góry. Nory kopie w skarpach i na skrajach lasów.'},
  hare: {n: 'Zając szarak', latin: 'Lepus europaeus', weight: 3, group: [1, 3],
    at: e => e.field || e.grass,
    d: 'Mieszkaniec otwartych pól. Dzień spędza w płytkim zagłębieniu zwanym kotliną, a w ucieczce kluczy i osiąga 70 km/h.'},
  stork: {n: 'Bocian biały', latin: 'Ciconia ciconia', weight: 5, months: [4, 8], calls: .06, strides: true, group: [1, 2],
    at: e => e.meadow || e.grass && !e.town,
    d: 'Wraca pod koniec marca, odlatuje w drugiej połowie sierpnia. Głosu prawie nie ma, za to klekocze dziobem na gnieździe.'},
  crane: {n: 'Żuraw', latin: 'Grus grus', weight: 2.4, months: [3, 10], calls: .3, strides: true, group: [2, 4],
    at: e => (e.field || e.meadow) && !e.town,
    d: 'Gniazduje na podmokłych śródleśnych bagnach, żeruje na polach. Donośny klangor słychać z kilku kilometrów.'},
  eagle: {n: 'Bielik', latin: 'Haliaeetus albicilla', weight: 1, soars: true, group: [1, 2], at: e => !e.town,
    d: 'Największy ptak szponiasty w Polsce, o rozpiętości skrzydeł do 2,4 m. Poluje na ryby i ptaki wodne, dorosły ma biały ogon.'},
  buzzard: {n: 'Myszołów', latin: 'Buteo buteo', weight: 2.4, calls: .15, soars: true, group: [1, 2], at: () => true,
    d: 'Najczęstszy ptak drapieżny polskich pól. Krąży z szeroko rozłożonym ogonem albo czatuje na słupach i drzewach.'},
  raven: {n: 'Kruk', latin: 'Corvus corax', weight: 1.2, calls: .2, soars: true, group: [1, 3], at: e => !e.town,
    d: 'Największy ptak wróblowy. Odzywa się głębokim „krok, krok”, a w locie potrafi przewrócić się na grzbiet.'},
  jay: {n: 'Sójka', latin: 'Garrulus glandarius', weight: 1.4, calls: .1, hops: true, trees: true, group: [1, 3],
    at: e => e.forest,
    d: 'Zakopuje na zimę tysiące żołędzi. Z zapomnianych wyrastają nowe dęby.'},
  yellowhammer: {n: 'Trznadel', latin: 'Emberiza citrinella', weight: 2, calls: .1, hops: true, group: [1, 4],
    at: e => (e.field || e.grass) && !e.town,
    d: 'Ptak miedz i zakrzaczeń śródpolnych. Zimą zbiera się w stada przy zabudowaniach.'},
  wagtail: {n: 'Pliszka siwa', latin: 'Motacilla alba', weight: 2, months: [3, 10], hops: true, group: [1, 2],
    at: e => e.town || e.grass || e.shore,
    d: 'Biega i nieustannie kiwa ogonem. Zjawia się w marcu, chętnie gniazduje przy domach i nad wodą.'}
};

const SHELLS = {deer: 5, roe: 5, boar: 9, fox: 12, hare: 8};
// Walking speed (m/s), half the length and half the width of the body (m).
const BUILD = {deer: [1, .8, .25], roe: [.9, .5, .16], boar: [.9, .65, .24], fox: [1.4, .3, .11], hare: [.7, .22, .08]}, BIRD = [0, .06, .05], TALL = [.55, .25, .14];
const LONG = 1.5;      // from the middle of the body to the nose, at most

// you: {body, speed}, in scene coordinates.
const winged = s => s.soars || s.hops || s.strides;

export function createWildlife(scene, terrain, flora, buildings, bridges, uniforms, camera, you, {onAppear}) {
  let company = null;           // the hiker, when there is one on foot
  const living = [], ready = new Set(), waiting = Object.keys(SPECIES);
  let wait = 3, building;

  // Bodies are modelled a few milliseconds per frame, before the first animal of a kind shows up.
  function prepare(ms) {
    for (const end = performance.now() + ms; waiting.length && performance.now() < end;) {
      const kind = waiting[0];
      building ??= winged(SPECIES[kind]) ? shapingBird(kind) : shaping(kind);
      if (building.next().done) { ready.add(waiting.shift()); building = null; }
    }
  }

  const habitat = (x, n) => {
    const kind = terrain.kind(x, n), field = terrain.field[terrain.ground(x, n)] > 0;
    return {field, maize: kind === 'maize' || kind === 'silage', forest: terrain.canopy(x, n) > 5, meadow: kind === 'meadow' || kind === 'marsh', reed: kind === 'reed',
      grass: ['meadow', 'rough', 'ley', 'clover', 'fallow', 'orchard'].includes(kind), town: ['garden', 'yard', 'lawn', 'allotment', 'pitch'].includes(kind), water: kind === 'water', built: kind === 'built', shore: terrain.level(x + 15, n) > 0 || terrain.level(x, n + 15) > 0};
  };

  function add(kind, x, n, herd = {x, n}) {
    const s = SPECIES[kind], flies = winged(s), body = flies ? bird(kind, uniforms, {shadow: !s.soars}) : quadruped(kind, SPEC[kind], uniforms, SHELLS[kind]);
    const a = {kind, body, mesh: body.root, x, n, herd, heading: Math.random() * 7, age: 0, rest: Math.random() * 6, speed: 0, turn: 0, enjoys: 0, petted: false, leaves: 0, curious: Math.random() < .5, flight: null, hop: 1 + Math.random() * 3,
      radius: 50 + Math.random() * 70, alt: 18 + Math.random() * 40, phase: Math.random() * 7};
    // No two animals of a herd are the same size.
    a.mesh.scale.setScalar(flies ? 1 : .86 + Math.random() * .2);
    scene.add(a.mesh);
    living.push(a);
    move(a, 0);
    return a;
  }

  // Look for a suitable spot ahead of the camera and settle a whole family there.
  function spawn(yaw, month) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const dir = yaw + (Math.random() - .5) * 1.5, d = 22 + Math.random() * 60;
      const x = camera.position.x + Math.sin(dir) * d, n = -camera.position.z + Math.cos(dir) * d, env = habitat(x, n);
      if (env.water || env.built || steepness(x, n) > 1.2) continue;
      const options = Object.entries(SPECIES).filter(([k, s]) => ready.has(k) && s.at(env) && (!s.months || month >= s.months[0] && month <= s.months[1]) && !living.some(a => a.kind === k));
      let r = Math.random() * options.reduce((sum, [, s]) => sum + s.weight, 0);
      const chosen = options.find(([, s]) => (r -= s.weight) <= 0);
      if (!chosen) continue;
      const [kind, s] = chosen, [least, most] = s.group, herd = {x, n}, wide = s.hops ? 5 : s.soars ? 30 : 12;
      for (let k = Math.floor(least + Math.random() * (most - least + 1)), tries = 0; k > 0 && tries < 25; tries++) {
        const px = x + (Math.random() - .5) * wide * 2, pn = n + (Math.random() - .5) * wide * 2;
        if (!s.soars && (terrain.water(px, pn) > terrain.height(px, pn) || steepness(px, pn) > 1.4 || buildings.push({x: px, n: pn}, 1).x !== px || bridges.near(px, pn, terrain.height(px, pn), LONG + .3))) continue;
        add(kind, px, pn, herd);
        k--;
      }
      if (Math.random() < (s.calls || 0)) onAppear(kind, Math.sin(dir - yaw), d);
      return kind;
    }
  }

  const steepness = (x, n) => Math.hypot(terrain.height(x + 2, n) - terrain.height(x - 2, n), terrain.height(x, n + 2) - terrain.height(x, n - 2)) / 4;
  // Under a bridge an animal stays on the ground.
  const ground = (x, n) => flora.solid(x, n, -Infinity);
  function move(a, dt) {
    const s = SPECIES[a.kind], m = a.mesh, away = m.position.distanceTo(camera.position);
    if (s.hops || s.strides) return flit(a, dt, away, s);
    if (s.soars) {
      a.phase += dt * 9 / a.radius;
      const x = a.x + Math.sin(a.phase) * a.radius, n = a.n + Math.cos(a.phase) * a.radius;
      m.position.set(x, Math.max(terrain.height(x, n), terrain.height(a.x, a.n)) + a.alt, -n);
      // Leaning into the circle.
      m.rotation.set(0, Math.PI - a.phase - Math.PI / 2, .32, 'YXZ');
      a.body.update(dt, {bank: .32, rate: {eagle: .42, buzzard: .6}[a.kind] || .75, glide: {eagle: .7, buzzard: .75}[a.kind] || .1});
      a.body.shade(terrain.light(x, n, m.position.y), away);
      return;
    }
    // They know no fear of the hiker: they look up, and the curious ones come closer. After a while with nobody stroking them they walk away.
    const [walk] = BUILD[a.kind], dx = you.body.x - a.x, dn = -you.body.z - a.n, far = company && dt && Math.abs(m.position.y - you.body.y) < 4 ? Math.hypot(dx, dn) : Infinity, met = far < 9;
    if (a.petted) a.rest = Math.max(a.rest, 1.5);
    else if (a.leaves > 0) { if (a.rest <= 0) { a.leaves -= dt; a.rest = -1; a.goal = Math.atan2(-dx, -dn); } }
    else if (far < 2.6) { a.rest = 4 + Math.random() * 3; a.leaves = 12 + Math.random() * 8; }
    else if (met && a.curious && you.speed < 2 && a.rest < 4) { a.rest = -1; a.goal = Math.atan2(dx, dn); }
    if ((a.rest -= dt) < -8) {
      a.rest = 4 + Math.random() * 9;
      // Graze on, but stay with the herd.
      const hx = a.herd.x - a.x, hn = a.herd.n - a.n;
      a.goal = Math.hypot(hx, hn) > 14 ? Math.atan2(hx, hn) + (Math.random() - .5) : a.heading + (Math.random() - .5) * 2.4;
    }
    // Look a few steps ahead: no lakes, walls, trunks or houses.
    const want = a.rest > 0 ? 0 : walk, limit = 1.05, before = a.heading;
    if (want) {
      const bad = h => {
        const x = a.x + Math.sin(h) * 3, n = a.n + Math.cos(h) * 3, p = flora.push({x, n}, .3, true, terrain.height(x, n));
        return (terrain.water(x, n) > terrain.height(x, n) ? 4 : 0) + Math.max(0, steepness(x, n) - limit) * 3 + (p.x !== x ? 1 : 0) + (buildings.push({x, n}, 1).x !== x ? 3 : 0) + (bridges.near(x, n, m.position.y, LONG) ? 6 : 0);
      };
      let best = null;
      for (const o of [0, .5, -.5, 1, -1, 1.7, -1.7, 2.6]) { const c = bad((a.goal ?? a.heading) + o) + Math.abs(o) * .3; if (!best || c < best.c) best = {c, h: (a.goal ?? a.heading) + o}; }
      a.heading += Math.atan2(Math.sin(best.h - a.heading), Math.cos(best.h - a.heading)) * Math.min(1, dt * 2.5);
    }
    a.speed += (want / (1 + steepness(a.x, a.n) * .6) - a.speed) * Math.min(1, dt * 3);
    if (!want && a.speed < .05) a.speed = 0;
    a.turn += ((dt ? (a.heading - before) / dt : 0) - a.turn) * Math.min(1, dt * 4);
    const next = buildings.push(flora.push({x: a.x + Math.sin(a.heading) * a.speed * dt, n: a.n + Math.cos(a.heading) * a.speed * dt}, .35, true, m.position.y || terrain.height(a.x, a.n)), .4);
    const onto = bridges.near(next.x, next.n, m.position.y, LONG) && !bridges.near(a.x, a.n, m.position.y, LONG);
    if (onto || terrain.water(next.x, next.n) > terrain.height(next.x, next.n) + .1) a.goal = a.heading + Math.PI;
    else Object.assign(a, next);
    m.position.set(a.x, ground(a.x, a.n), -a.n);
    m.rotation.y = Math.PI - a.heading;
    a.body.update(dt, {speed: a.speed, turn: a.turn, height: (x, z) => ground(x, -z), rests: a.kind === 'fox' || a.kind === 'hare', pet: a.enjoys += ((a.petted ? 1 : 0) - a.enjoys) * Math.min(1, dt * 3),
      gaze: met && !(a.leaves > 0 && a.rest < 0) ? -Math.atan2(Math.sin(Math.atan2(dx, dn) - a.heading), Math.cos(Math.atan2(dx, dn) - a.heading)) : undefined});
    a.body.shade(terrain.light(a.x, a.n, m.position.y) * (terrain.canopy(a.x, a.n) > 5 ? .4 : 1), away);
  }

  // Small birds hop and peck, now and then fly up and settle elsewhere, some in treetops. The tall ones walk slowly and look for food.
  function flit(a, dt, away, s) {
    const m = a.mesh, near = company && m.position.distanceTo(you.body) < 6;
    // One that was stroked flies away from the hiker.
    const leaves = a.leaves > 0 && !a.petted && a.rest <= dt;
    if (!a.flight && (leaves || !near && (a.hop -= dt * (s.strides ? .015 : .06)) < 0)) {
      const dir = leaves ? Math.atan2(a.x - you.body.x, a.n + you.body.z) + (Math.random() - .5) * 3 : Math.random() * 7, d = (12 + Math.random() * 22) * (s.strides ? 1.7 : 1);
      const back = Math.hypot(a.herd.x - a.x, a.herd.n - a.n) > 45, x = back ? a.herd.x : a.x + Math.sin(dir) * d, n = back ? a.herd.n : a.n + Math.cos(dir) * d;
      const top = s.trees && flora.treetop(x, n), to = top || {x, n, y: flora.solid(x, n)};
      if (terrain.water(to.x, to.n) > to.y) return;
      a.flight = {t: 0, from: m.position.clone(), to, time: Math.hypot(to.x - a.x, to.n - a.n) / 9 + .5};
      a.hop = .5 + Math.random();
      a.leaves = 0;
    }
    if (a.flight) {
      const f = a.flight, before = m.position.clone();
      f.t = Math.min(1, f.t + dt / f.time);
      const k = f.t, y = f.from.y + (f.to.y - f.from.y) * k + Math.sin(Math.PI * k) * (s.strides ? 7 : 3.5) + (s.strides ? 0 : Math.abs(Math.sin(k * f.time * 5)) * .25 * Math.sin(Math.PI * k));
      a.x = f.from.x + (f.to.x - f.from.x) * k;
      a.n = -f.from.z + (f.to.n + f.from.z) * k;
      m.position.set(a.x, Math.max(y, flora.solid(a.x, a.n)), -a.n);
      if (dt) a.heading = Math.atan2(m.position.x - before.x, before.z - m.position.z);
      a.body.update(dt, {climb: f.t < .4 ? 1 : .3, hover: Math.max(f.t < .15 ? .7 : 0, f.t > .85 ? .9 : 0), rate: s.strides ? .55 : 2.2, glide: -.2});
      if (f.t === 1) { a.flight = null; a.perch = f.to.y; }
    } else if (s.strides) {
      // A few steps, a look around, a peck.
      if (!a.petted) a.rest -= dt;
      if (a.rest < -5) { a.rest = 2 + Math.random() * 6; a.goal = a.heading + (Math.random() - .5) * 2; a.pecks = Math.random() < .6; }
      const ahead = {x: a.x + Math.sin(a.heading) * 1.2, n: a.n + Math.cos(a.heading) * 1.2}, clear = buildings.push(flora.push(ahead, .3, true, m.position.y), .3), stuck = Math.hypot(clear.x - a.x - Math.sin(a.heading) * 1.2, clear.n - a.n - Math.cos(a.heading) * 1.2) > .05 || terrain.water(ahead.x, ahead.n) > terrain.height(ahead.x, ahead.n) + .25;
      if (stuck) a.goal = a.heading + 1.6;
      a.speed += ((a.rest < 0 ? TALL[0] : 0) - a.speed) * Math.min(1, dt * 4);
      if (a.goal !== undefined) a.heading += Math.atan2(Math.sin(a.goal - a.heading), Math.cos(a.goal - a.heading)) * Math.min(1, dt * 1.5);
      if (!stuck) { a.x += Math.sin(a.heading) * a.speed * dt; a.n += Math.cos(a.heading) * a.speed * dt; }
      a.steps = (a.steps || 0) + a.speed * dt * 5.2;
      a.peck = (a.peck || 0) + ((a.rest > 1 && a.pecks && Math.sin(a.age * 1.3) > -.2 ? 1 : 0) - (a.peck || 0)) * Math.min(1, dt * 5);
      m.position.set(a.x, terrain.height(a.x, a.n), -a.n);
      a.body.update(dt, {perch: 1, stride: a.speed > .05 ? a.steps : 0, peck: a.peck});
    } else {
      // A quick hop now and then.
      if (!a.petted) a.rest -= dt;
      if (a.rest < 0 && a.perch === undefined) { a.rest = .6 + Math.random() * 3; a.heading += (Math.random() - .5) * 2; a.jump = .22; }
      if (a.jump > 0) { a.jump -= dt; a.x += Math.sin(a.heading) * dt * .9; a.n += Math.cos(a.heading) * dt * .9; }
      const ground = flora.solid(a.x, a.n);
      if (a.perch !== undefined && a.perch - ground < .3) a.perch = undefined;
      m.position.set(a.x, (a.perch ?? ground) + Math.max(0, Math.sin(Math.max(0, a.jump || 0) / .22 * Math.PI)) * .07, -a.n);
      a.body.update(dt, {perch: 1});
    }
    m.rotation.set(0, Math.PI - a.heading, 0);
    a.body.shade(terrain.light(a.x, a.n, m.position.y), away * 2);
  }

  // Where (x, n) lies next to the body of a: metres between them, and the way from its spine.
  function beside(a, x, n) {
    const [, long, wide] = BUILD[a.kind] || (SPECIES[a.kind].strides ? TALL : BIRD), k = a.mesh.scale.x, s = Math.sin(a.heading), c = Math.cos(a.heading), u = Math.min(long * k, Math.max(-long * k, (x - a.x) * s + (n - a.n) * c)), dx = x - a.x - s * u, dn = n - a.n - c * u, d = Math.hypot(dx, dn) || .001;
    return {gap: d - wide * k, dx, dn, d, u, wide: wide * k};
  }

  return {
    living, add, spawn,
    // walker: whether the hiker is about.
    update(dt, yaw, above, month, walker, still) {
      company = walker;
      prepare(2.5);
      for (let i = living.length - 1; i >= 0; i--) {
        const a = living[i];
        move(a, dt);
        a.age += dt;
        // Those on the bed of a drained lake are gone when the water comes back.
        if (terrain.water(a.x, a.n) > a.mesh.position.y + .6 || a.mesh.position.distanceTo(camera.position) > 600 || a.age > 240 && a.mesh.position.distanceTo(camera.position) > 60) {
          scene.remove(a.mesh);
          a.body.dispose();
          living.splice(i, 1);
        }
      }
      // Animals only when you are down among them, not when flying high.
      if (above < 60 && !still && (wait -= dt) < 0) {
        wait = 7 + Math.random() * 12;
        if (new Set(living.map(a => a.herd)).size < 4 && living.length < 14) spawn(yaw, month);
      }
    },
    // Whoever stands within reach of a hiker at p, scene coordinates: {a, far} or null.
    closest(p, reach) {
      let best = null;
      for (const a of living) {
        if (SPECIES[a.kind].soars || a.flight || Math.abs(a.mesh.position.y - p.y) > 1.1) continue;
        const far = beside(a, p.x, -p.z).gap;
        if (far < reach && (!best || far < best.far)) best = {a, far};
      }
      return best;
    },
    // Keep a walker out of their bodies; p: {x, n}.
    push(p, gap, y) {
      for (const a of living) {
        if (SPECIES[a.kind].soars || a.flight || Math.abs(a.mesh.position.y - y) > 1.6 || Math.abs(a.x - p.x) > 3 || Math.abs(a.n - p.n) > 3) continue;
        const {gap: free, dx, dn, d} = beside(a, p.x, p.n);
        if (free < gap) { p.x += dx / d * (gap - free); p.n += dn / d * (gap - free); }
      }
      return p;
    },
    beside,
    // Points on the head, the nape and the back that a hand may stroke, scene coordinates.
    coat(a, out) {
      if (SPECIES[a.kind].strides) return out.map((v, i) => v.copy(a.mesh.position).add({x: Math.sin(a.heading) * (.05 - i * .1), y: .82 - i * .05, z: -Math.cos(a.heading) * (.05 - i * .1)}));
      if (SPECIES[a.kind].hops) return out.map((v, i) => v.copy(a.mesh.position).add({x: Math.sin(a.heading) * (.03 - i * .03), y: .13 - i * .015, z: -Math.cos(a.heading) * (.03 - i * .03)}));
      const {joints: J, stroke} = a.body;
      return ['head', 'neck', 'chest'].map((k, i) => J[k].localToWorld(out[i].fromArray(stroke[i].map((v, c) => v - J[k].rest[c]))));
    },
    pick(raycaster) {
      // Generous hit spheres: the animals are small on screen.
      return living.find(a => raycaster.ray.distanceSqToPoint(a.mesh.position.clone().setY(a.mesh.position.y + .6)) < 2.5);
    }
  };
}
