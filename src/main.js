import * as T from 'three';
import '@fontsource-variable/inter';
import './style.css';
import {createTerrain} from './terrain.js';
import {createLinePainter, createMarkers} from './lines.js';
import {createSky, FOG} from './sky.js';
import {createFlora} from './flora.js';
import {FLOWERS} from './flowers.js';
import {TREES, unpackTrees} from './trees.js';
import {createControls, MODES} from './controls.js';
import {createPlaces, GROUPS, AMOUNT} from './places.js';
import {createMinimap} from './minimap.js';
import {createSound} from './sound.js';
import {createNotice, whereabouts} from './notice.js';
import {createWildlife, SPECIES} from './wildlife.js';
import {bytes, lineDistance, sunDirection} from './geo.js';
import {MONTHS} from './season.js';
import {areaIndex, decode, distanceIndex} from './paths.js';
import {createPace} from './pace.js';
import {createStreams, sunkIn} from './water.js';
import {createPaving, createMarkings} from './paving.js';
import {createBuildings} from './buildings.js';
import {createBridges} from './bridges.js';
import {createLandmarks} from './landmarks.js';
import {createHorizon} from './horizon.js';
import {shadingUniforms, LAYER} from './shading.js';
import {createClouds} from './clouds.js';
import {WEATHER, createWeather, createPrecipitation, localTime, weatherNow} from './weather.js';
import {createLightning} from './lightning.js';
import {createDial} from './dial.js';
import {createCamp} from './camp.js';
import {createShadows} from './shadows.js';
import {createGallery} from './gallery.js';
import {createPetting} from './petting.js';

const $ = id => document.getElementById(id);
const json = async name => {
  const res = await fetch(`data/${name}.json`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
};

async function start() {
  const canvas = $('scene');
  const renderer = new T.WebGLRenderer({canvas, antialias: true});
  let ratio = Math.min(devicePixelRatio, 1.75);
  renderer.setPixelRatio(ratio);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(62, 1, 1.2, 90000);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const sky = createSky(scene);
  const hemi = new T.HemisphereLight(0xffffff, 0x4a4a3a, 1), sun = new T.DirectionalLight(0xffffff, 1);
  // Lambert materials divide by pi; the terrain shader does not.
  hemi.intensity = sun.intensity = Math.PI;
  scene.add(hemi, sun);
  scene.fog = new T.FogExp2(0xffffff, .0001);
  const precipitation = createPrecipitation(scene);

  const [[places, trails, streams, roads, marks, wires, rivers, streets, plants], forest] = await Promise.all([Promise.all(['places', 'trails', 'streams', 'roads', 'marks', 'wires', 'rivers', 'streets', 'plants'].map(json)), bytes('data/trees.gz')]);
  for (const t of trails) t.s = t.s.map(decode);
  for (const w of streams) { w.p = decode(w.p); w.w = w.w.map(v => v / 10); }
  for (const list of Object.values(roads.lines)) list.forEach((r, i) => { list[i] = {p: decode(r.slice(1)), w: [r[0] / 10, r[0] / 10]}; });
  for (const list of Object.values(roads.areas)) list.forEach((a, i) => { list[i] = a.map(decode); });
  const ways = streets.flatMap(({n, s}) => s.map(p => ({n, p: decode(p)})));
  const {gravel, dirt, slabs, paved, asphalt} = roads.lines, street = distanceIndex([...paved, ...asphalt], 20000);
  const loose = distanceIndex([...trails.flatMap(t => t.s.map(p => ({p, w: [1.4, 1.4]}))), ...gravel, ...dirt, ...slabs], 20000), trail = (x, n) => Math.min(loose(x, n), street(x, n));
  // Nothing grows on roads and squares.
  const {gravel: yards, ...hard} = roads.areas, firm = areaIndex(Object.values(hard).flat(), 20000, 24000), rough = areaIndex(yards, 20000, 24000);
  const bare = (x, n) => Math.min(trail(x, n), firm(x, n), rough(x, n));
  const stream = distanceIndex(streams, 20000), wide = streams.filter(s => s.w[1] >= 2.5);
  const uniforms = Object.assign(sky.uniforms, shadingUniforms());
  const pave = createPaving(uniforms, [...asphalt, ...paved, ...slabs], roads.areas.paved || [], dirt);
  const terrain = await createTerrain(scene, uniforms, createLinePainter(trails, streams, roads)), horizon = await createHorizon(scene, terrain, uniforms);
  const flora = createFlora(scene, terrain, uniforms, unpackTrees(forest), {trail: bare, stream}, {loose: loose.data, street: street.data, squares: [firm.data, rough.data], stream: stream.data});
  const markings = createMarkings(scene, terrain, uniforms, asphalt);
  const running = createStreams(scene, terrain, uniforms, streams, flora.solid);
  const buildings = await createBuildings(scene, terrain, uniforms, trail);
  const bridges = createBridges(scene, terrain, uniforms, roads.bridges, stream), landmarks = createLandmarks(scene, terrain, uniforms, marks, wires), {solid} = flora;
  terrain.deck = bridges.deck;
  // Feet stand on bridges too, unless they are at height y well below.
  flora.solid = (x, n, y = Infinity) => { const deck = bridges.deck(x, n); return deck > y + .9 ? solid(x, n) : Math.max(solid(x, n), deck); };
  const markers = createMarkers(scene, terrain, trails, street);
  const sound = createSound();
  // What is under the feet, for the sound of a step.
  const underfoot = (x, n) => {
    const y = terrain.height(x, n), kind = terrain.kind(x, n), frozen = terrain.frozen;
    if (terrain.deck(x, n) > y) return 'rock';
    if (terrain.water(x, n) > y + .04) return frozen ? 'ice' : 'wade';
    if (stream(x, n) < 0 && !frozen) return uniforms.gone.value.y > .6 ? 'gravel' : 'wade';
    if (street(x, n) < 0 || firm(x, n) < 0) return 'rock';
    if (y > uniforms.snowLine.value) return 'snow';
    if (bare(x, n) < .2) return 'gravel';
    return ['yard', 'pit', 'sand'].includes(kind) ? 'gravel' : terrain.canopy(x, n) > 4 ? 'forest' : 'grass';
  };
  const controls = createControls(canvas, camera, scene, terrain, flora, buildings, bridges, uniforms, {
    onStep: (who, weight, x, n, pan) => sound.step(underfoot(x, n), weight, pan),
    onSplash: force => sound.splash(force),
    onStroke: (force, kick) => sound.stroke(force, kick, Math.random() * .3 - .15)
  });
  const camp = createCamp(scene, terrain, flora, buildings, uniforms, controls.bodies.hiker, (x, n) => Math.min(stream(x, n), bare(x, n))), {push} = flora;
  // Poles and towers, the fire and the tent stand in the way too.
  flora.push = (p, gap, trunks) => camp.push(landmarks.push(push(p, gap, trunks), gap), gap);
  const ui = createPlaces({places, rivers, streets: ways, trails, marks, terrain, camera, controls, gallery: createGallery($('gallery')),
    dom: {labels: $('labels'), search: $('search'), results: $('results'), card: $('card'), panels: ['tools', 'skyPanel', 'mapBox', 'finder'].map($)}});
  const map = createMinimap($('mapBox'), $('map'), terrain, trails, streams, roads, controls);
  const animals = createWildlife(scene, terrain, flora, buildings, bridges, uniforms, camera, controls.state, {onAppear: (...a) => sound.voice(...a)});
  const petting = createPetting(animals, controls.state);
  controls.state.crowd = animals.push;
  const storm = createLightning(scene, terrain, uniforms.flash, away => sound.thunder(away));
  const drifting = createClouds(scene, terrain, uniforms);
  const shadows = createShadows(renderer, uniforms);
  let fade;
  const arrive = createNotice(whereabouts({places, rivers, streets: ways}), name => {
    $('here').textContent = name;
    $('here').classList.add('on');
    clearTimeout(fade);
    fade = setTimeout(() => $('here').classList.remove('on'), 4000);
  });

  // Start over the castle hill, looking across the town.
  const you = controls.state;
  you.yaw = you.heading = 2.72;
  you.pitch = -.2;
  you.body.set(10330, terrain.height(10330, 9000) + 75, -9000);

  let month = 5, light, under = 0, shadowed = null;
  const weather = createWeather('sun'), cold = () => MONTHS[month - 1].snow < 1500, calm = () => (month > 7 || month < 5) && dial.hour > 3 && dial.hour < 10;
  const relight = () => {
    light = sky.set(dial.hour, month, weather.now, under);
    document.body.classList.toggle('night', light.day < .45);
    const u = sky.uniforms, dir = u.sunDir.value;
    sun.position.copy(dir);
    sun.color.copy(u.sunColor.value);
    hemi.color.copy(u.skyColor.value);
    scene.fog.color.copy(u.fogColor.value);
    scene.fog.density = u.density.value * 1.3;
    u.wind.value = weather.now.wind;
    terrain.frozen = u.snowLine.value < -80;
    u.rain.value = terrain.frozen ? 0 : weather.now.rain;
    // The shadows of the hills follow in steps of half a degree.
    if (!shadowed || shadowed.dot(dir) < .99996) terrain.castShadows(shadowed = dir.clone());
  };
  const dial = createDial($('dial'), 11, relight, hour => sunDirection(hour, month)[1]);
  for (const [id, w] of Object.entries(WEATHER)) {
    const b = document.createElement('button');
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${w.icon}"/></svg>`;
    b.title = w.n;
    b.setAttribute('aria-label', w.n);
    b.onclick = () => { weather.set(id); report(); };
    $('weather').append(b);
  }
  // The month decides whether it rains or snows: of the two only one can be chosen.
  const falling = id => id === 'rain' || id === 'snow' ? cold() ? 'snow' : 'rain' : id;
  const report = () => {
    Object.keys(WEATHER).forEach((id, i) => {
      const b = $('weather').children[i];
      b.hidden = falling(id) !== id;
      b.setAttribute('aria-pressed', String(id === weather.name));
    });
    $('flow').setAttribute('aria-pressed', String(weather.playing));
  };
  // One button for everything that changes by itself: the time of day and the weather.
  $('flow').onclick = () => { weather.playing = !weather.playing; report(); };
  report();
  $('month').append(...MONTHS.map((m, i) => new Option(m.n, i + 1, false, i + 1 === month)));
  const turn = () => { if (falling(weather.name) !== weather.name) weather.set(falling(weather.name)); report(); relight(); dial.paint(); terrain.season(month); horizon.season(month); flora.season(month); map.season(month, drained); };
  $('month').onchange = e => { month = Number(e.target.value); turn(); };
  let drained = false, ebb = 0;
  turn();
  // The season, the hour and the weather that are there now; they stay until time is let go.
  $('now').onclick = async () => {
    const b = $('now'), text = b.textContent, now = localTime(new Date());
    month = now.month;
    $('month').value = month;
    dial.set(now.hour, false);
    turn();
    weather.playing = false;
    b.disabled = true;
    try { weather.set(falling(await weatherNow())); } catch { b.textContent = 'brak połączenia'; setTimeout(() => { b.textContent = text; }, 3000); }
    b.disabled = false;
    report();
  };

  // The plug of all lakes and rivers. The level falls faster and faster: ponds are empty at once, the deepest lakes last.
  $('water').onclick = e => {
    e.currentTarget.blur();
    drained = !drained;
    e.currentTarget.setAttribute('aria-pressed', String(!drained));
    map.season(month, drained);
  };
  const drain = dt => {
    if (ebb === Number(drained)) return;
    ebb = T.MathUtils.clamp(ebb + (drained ? dt : -dt) / 9, 0, 1);
    uniforms.gone.value.set(14 * ebb ** 2.2, T.MathUtils.smoothstep(ebb, 0, .35));
    // Nobody camps under water.
    for (const kind of ['fire', 'tent']) { const p = camp.places[kind]; if (p && terrain.water(p.x, p.n) > terrain.height(p.x, p.n) + .2) camp.places[kind] = null; }
  };

  let lines = true;
  // Sound is on, but browsers let it begin only after the first click or key.
  let begun = false;
  const begin = () => {
    if (!begun) { begun = true; sound.set(Number($('volume').value)); }
    else if (sound.wake()) for (const type of ['pointerup', 'keydown']) removeEventListener(type, begin, true);
  };
  for (const type of ['pointerup', 'keydown']) addEventListener(type, begin, true);
  // A click silences the sound and brings it back as loud as it was.
  let loud = Number($('volume').value);
  const hear = volume => {
    if (volume) loud = volume;
    sound.set(volume);
    $('volume').value = volume;
    $('sound').setAttribute('aria-pressed', String(volume > 0));
  };
  $('sound').onclick = () => hear(Number($('volume').value) ? 0 : loud);
  $('volume').oninput = () => hear(Number($('volume').value));
  $('volume').onpointerup = () => $('volume').blur();              // the keys go back to walking
  // The colours of the trails: hidden, fading from afar, fading only close by, or steady.
  const FADE = ['fade-far', 'fade-near', 'fade-none'];
  const colour = (on, fade = uniforms.trailsNear.value) => {
    lines = on;
    uniforms.trailsOn.value = on ? 1 : 0;
    uniforms.trailsNear.value = fade;
    map.paint(on);
    $('trailEye').setAttribute('aria-pressed', String(on));
    FADE.forEach((id, i) => $(id).setAttribute('aria-checked', String(i === fade)));
  };
  $('trailEye').onclick = () => colour(!lines);
  FADE.forEach((id, i) => { $(id).onclick = () => colour(true, i); });

  // Zen: only the view. A way out shows up when the pointer moves.
  let calmDown;
  const zen = on => {
    document.body.classList.toggle('zen', on);
    open();
    map.resize(false);
    if (on) wake(); else document.body.classList.remove('awake');
  };
  const wake = () => {
    if (!document.body.classList.contains('zen')) return;
    document.body.classList.add('awake');
    clearTimeout(calmDown);
    calmDown = setTimeout(() => document.body.classList.remove('awake'), 2200);
  };
  $('zenEnd').onclick = () => zen(false);
  for (const type of ['pointermove', 'pointerdown']) addEventListener(type, wake);

  // A hiker can make camp.
  for (const kind of ['fire', 'tent', 'torch']) $(kind).onclick = e => {
    const there = camp.toggle(kind, controls.state.body, controls.state.heading), b = e.currentTarget;
    b.blur();
    if (there === undefined) b.animate([0, -5, 5, -3, 3, 0].map(x => ({transform: `translateX(${x}px)`})), 350);      // no room here
    else b.setAttribute('aria-pressed', String(there));
  };

  $('roast').onclick = e => { e.currentTarget.blur(); e.currentTarget.setAttribute('aria-pressed', String(camp.roast(controls.state))); };
  $('pet').onclick = e => { e.currentTarget.blur(); e.currentTarget.setAttribute('aria-pressed', String(petting.toggle())); };
  $('dive').onclick = e => { e.currentTarget.blur(); controls.dive(); };
  // Each of these shows only where it can be used.
  const offer = (s, mode) => {
    const free = mode === 'hiker' && !s.travel, camping = free && !s.swimming, x = s.body.x, n = -s.body.z;
    const show = {fire: camping, tent: camping, torch: camping || free && s.diving, roast: camping && (camp.roasting || camp.warm(x, n)), dive: !s.travel && !terrain.frozen && terrain.water(x, n) - terrain.height(x, n) > 2 && (mode === 'ghost' ? s.body.y < terrain.water(x, n) + 40 : free && s.swimming), pet: petting.on || Boolean(petting.choice)};
    for (const id in show) $(id).hidden = !show[id];
    $('camp').hidden = !Object.values(show).some(Boolean);
    for (const kind of ['fire', 'tent']) if (!camp.places[kind]) $(kind).setAttribute('aria-pressed', 'false');
    $('roast').setAttribute('aria-pressed', String(camp.roasting));
    $('pet').setAttribute('aria-pressed', String(petting.on));
    $('dive').setAttribute('aria-pressed', String(s.under > 0));
    $('dive').lastElementChild.textContent = s.under ? `${(s.under - s.body.y - (s.diving ? .7 : 0)).toFixed(1).replace('.', ',')} m` : '';
  };

  // Menus above the bar: one at a time.
  const menus = {who: 'modes', names: 'nameMenu', trails: 'trailMenu', about: 'info'};
  const open = id => {
    if (id) map.resize(false);
    for (const [button, menu] of Object.entries(menus)) {
      $(menu).hidden = button !== id;
      $(button).setAttribute('aria-expanded', String(button === id));
    }
  };
  for (const [button, menu] of Object.entries(menus)) $(button).onclick = () => open($(menu).hidden && button);
  $('info').querySelector('.close').onclick = () => open();
  canvas.addEventListener('pointerdown', () => open());
  for (const mode of MODES) $(mode).onclick = () => { controls.become(mode); open(); };

  // Names: what kinds, and how many.
  const chosen = new Set(Object.keys(GROUPS));
  let amount = 'some', named = true;
  const choose = () => {
    ui.choose(named ? [...chosen] : [], amount);
    [...$('groups').children].forEach(b => b.setAttribute('aria-pressed', String(b.value === 'all' ? chosen.size === Object.keys(GROUPS).length : chosen.has(b.value))));
    [...$('amount').children].forEach(b => b.setAttribute('aria-checked', String(b.value === amount)));
    $('eye').setAttribute('aria-pressed', String(named));
  };
  const option = (parent, value, text, handler) => {
    const b = document.createElement('button');
    b.value = value;
    b.textContent = text;
    b.onclick = () => { handler(); named = true; choose(); };
    $(parent).append(b);
    return b;
  };
  for (const [id, [text]] of Object.entries(AMOUNT)) option('amount', id, text, () => { amount = id; }).setAttribute('role', 'radio');
  option('groups', 'all', 'Wszystkie', () => {
    const full = chosen.size === Object.keys(GROUPS).length;
    chosen.clear();
    if (!full) Object.keys(GROUPS).forEach(g => chosen.add(g));
  });
  for (const [id, [text]] of Object.entries(GROUPS)) option('groups', id, text, () => { if (!chosen.delete(id)) chosen.add(id); });
  $('eye').onclick = () => { named = !named; choose(); };
  choose();

  $('mapClose').onclick = () => map.resize(false);
  const hold = $('forward');
  hold.onpointerdown = e => { hold.setPointerCapture(e.pointerId); controls.keys.add('touch-forward'); };
  hold.onpointerup = hold.onpointercancel = () => controls.keys.delete('touch-forward');

  // Cards of flowers and trees, with a photograph.
  const plant = (s, extra) => ui.card(s.n, [['kind', s.latin], ['trail', extra], ['desc', s.d]], null, plants[s.latin] && ui.photograph(plants[s.latin], s.latin));
  const eyeAt = () => ({x: camera.position.x, n: -camera.position.z});
  canvas.addEventListener('pick', e => {
    const {x, y} = e.detail, ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera);
    if (controls.state.under) return ui.show(null, {x: controls.state.body.x, n: -controls.state.body.z});
    const a = animals.pick(ray);
    if (!a) {
      // Flowers close by, unless a hill is in between.
      const hit = ui.hit(x, y), f = hit && Math.hypot(hit.x - eyeAt().x, hit.n - eyeAt().n) < 25 && flora.flowers.near(hit.x, hit.n, .45);
      if (f) return plant(FLOWERS[f.kind]);
      const wood = flora.timber(ray.ray.origin, ray.ray.direction, 150);
      return wood ? plant(TREES[wood.species], `${Math.round(wood.tall)} m`) : ui.pick(x, y);
    }
    const s = SPECIES[a.kind];
    ui.card(s.n, [['kind', s.latin], ['desc', s.d]]);
    sound.voice(a.kind, 0, a.mesh.position.distanceTo(camera.position));
  });
  addEventListener('keydown', e => {
    if (e.target.closest?.('input,select')) return;
    if (e.code === 'KeyM') map.toggle();
    if (e.code === 'KeyG' && !e.repeat && (petting.on || petting.choice)) petting.toggle();
    if (e.code === 'KeyZ' && !e.ctrlKey && !e.metaKey) zen(!document.body.classList.contains('zen'));
    if (e.code === 'Escape') { if (document.body.classList.contains('zen')) return zen(false); ui.hide(); map.resize(false); open(); }
  });

  // Slow machines get fewer pixels first, then shorter distances for plants.
  // Loading and the first moments after a glide say nothing about the machine.
  let reach = 1, missing = 1;
  const pace = createPace([{get: () => ratio, set: v => renderer.setPixelRatio(ratio = v), low: Math.min(1, ratio)}, {get: () => reach, set: v => { terrain.reach = reach = v; }, low: .32}]);
  const keepUp = ms => { if (!document.hidden && ms <= 2500 && !missing && !controls.state.travel && performance.now() >= 12000) pace(ms); };

  const size = new T.Vector2();
  let shape, previous, slow = 1, env = {height: 50, above: 100, forest: false, stream: 999, wet: false, field: false, town: false};
  renderer.setAnimationLoop(now => {
    const dt = previous === undefined ? 0 : Math.min(.08, (now - previous) / 1000);
    if (previous !== undefined) keepUp(now - previous);
    previous = now;
    const s = controls.state, points = controls.focus(), eye = camera.position;
    if (weather.playing) dial.set(dial.hour + dt / 60);       // an hour in a minute
    const was = weather.name;
    if (weather.update(dt, cold(), calm())) relight();
    if (weather.name !== was) report();
    drain(dt);
    controls.update(dt);
    camp.update(dt, now / 1000, camera, renderer.getDrawingBufferSize(size), s);
    // In the fog the day is grey.
    const sea = weather.now.sea, below = sea > FOG ? 1 - T.MathUtils.smoothstep(eye.y, sea - LAYER, sea) : 0;
    if (Math.abs(below - under) > .01 || below !== under && below % 1 === 0) { under = below; relight(); }
    const mode = s.travel ? s.travel.mode : s.mode;
    if (mode !== shape) {
      shape = mode;
      for (const m of MODES) $(m).setAttribute('aria-pressed', String(m === mode));
      $('who').textContent = $(mode).textContent;
    }
    uniforms.body.value.copy(s.body);
    // Inside a lake: how clear its water is, and what colour.
    if (Boolean(s.under) !== Boolean(uniforms.inLake.value.x)) {
      terrain.sunk = Boolean(s.under);
      camera.far = s.under ? 260 : 90000;
      camera.updateProjectionMatrix();
    }
    if (s.under) sunkIn(uniforms, s.under, s.under - eye.y); else uniforms.inLake.value.set(0, 0, 0, 0);
    // More work per frame while the first view or the end of a glide is being filled in.
    const rush = now < 9000 || s.travel ? 3 : 1;
    terrain.update(points, s.body.y, 4 * rush);
    missing = flora.update(points, eye, reach, 3.5 * rush, s.travel ? 0 : s.speed);
    buildings.update(points, eye, reach, 2);
    markings(points, eye, reach, 1);
    running(renderer.domElement.height, camera.fov, eye);
    bridges.update(eye);
    pave(eye);
    landmarks.update(dt, renderer.domElement.height, camera.fov, eye, weather.now.wind);
    markers(camera, lines);
    const x = s.body.x, n = -s.body.z, ground = terrain.top(x, n);
    // The animals stand in the shade of trees too.
    const shade = terrain.light(x, n, s.body.y) * (s.body.y - ground < 12 && terrain.canopy(x, n) > 5 ? .45 : 1);
    sun.intensity += (Math.PI * shade - sun.intensity) * Math.min(1, dt * 5);
    const above = s.body.y - ground, winter = sky.uniforms.snowLine.value < 1600;
    sky.uniforms.time.value = now / 1000;
    // Fog and far plane are handled by the shader; lambert objects use lights.
    animals.update(dt, s.yaw, above, month, s.mode === 'hiker' && !s.travel, weather.now.thunder > .5);
    petting.update(dt);
    sound.update(dt, {...env, stream: ebb < .3 ? env.stream : 999, fire: camp.near(x, n), swim: s.swimming, under: s.under > 0, above, speed: s.speed, sun: light.up, month, winter, wind: weather.now.wind, rain: winter ? 0 : weather.now.rain});
    precipitation(now / 1000, s.under ? {...weather.now, rain: 0, snow: 0} : weather.now, winter);
    drifting(dt, s.under ? 0 : weather.now.puffs, weather.now.wind, eye);
    storm(dt, weather.now.thunder, eye, s.yaw, size, s.under > 0);
    if ((slow += dt) > .35) {
      slow = 0;
      let water = 999;
      for (const w of wide) if (Math.abs(w.p[0][0] - x) < 1500 && Math.abs(w.p[0][1] - n) < 1500) water = Math.min(water, lineDistance(x, n, w.p));
      const kind = terrain.kind(x, n), near = (r, test) => [0, 1.6, 3.1, 4.7].some(a => test(x + r * Math.sin(a), n + r * Math.cos(a)));
      env = {height: ground, forest: terrain.canopy(x, n) > 5, stream: water, wet: near(60, (u, v) => terrain.level(u, v) > 0 || terrain.kind(u, v) === 'reed'), town: near(25, (u, v) => ['built', 'garden', 'yard'].includes(terrain.kind(u, v))), field: terrain.field[terrain.ground(x, n)] > 0 || kind === 'meadow' || kind === 'rough'};
      if (!s.travel && !s.under) arrive(now / 1000, x, n, above);
      ui.refresh();
      map.draw();
      offer(s, mode);
    }
    shadows(camera, controls.trunk(), animals.living.map(a => a.mesh));
    renderer.render(scene, camera);
    ui.place();
    $('rose').style.transform = `rotate(${-s.yaw}rad)`;
  });
  $('loading').hidden = true;
  if (import.meta.env.DEV || location.search.includes('debug')) {
    window.dzierzgon = {T, roads, bridges, trail, stream, trails, streams, uniforms, buildings, weather, dial, scene, flora, camera, controls, terrain, animals, ui, places, camp, petting, renderer, sound, landmarks, marks};
  }
}

start().catch(error => {
  console.error(error);
  $('loading').textContent = 'Nie udało się uruchomić widoku 3D.';
});
