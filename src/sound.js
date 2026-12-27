// Wind, rain, splashes and thunder are synthesised here; the animals, the steps and the stream are recordings.

// Clips in public/voices, <kind>1.mp3 and so on (cut by pipeline/voices.py): [how many, loudness].
export const CLIPS = {lark: [2, .13], yellowhammer: [2, .12], corncrake: [2, .2], crane: [2, .45], buzzard: [2, .24], geese: [2, .4], roe: [2, .26], frog: [2, .2], toad: [2, .24], reedwarbler: [2, .16], nightingale: [2, .26], eagle: [1, .22],
  stork: [1, .2], swallow: [1, .12], sparrow: [2, .11], dove: [2, .17], starling: [2, .12], wagtail: [1, .11], blackbird: [2, .18], chiffchaff: [1, .13], blackcap: [1, .15], tit: [2, .13], oriole: [1, .24], pigeon: [1, .2],
  jay: [2, .12], robin: [2, .15], thrush: [2, .2], wren: [2, .16], chaffinch: [2, .16], cuckoo: [2, .3], woodpecker: [1, .22], raven: [2, .3], owl: [2, .3], deer: [3, .5], fox: [4, .22]};
// Steps in public/voices, step_<ground>.mp3: eight in each, one every SLOT seconds; how loud they are.
export const STEPS = {grass: .19, forest: .09, gravel: .1, rock: .12, snow: .21, ice: .07, wade: .13, floor: .35};
const SLOT = .6;
const LOOP = 40;      // seconds of stream.mp3, which runs over by a tenth of a second at both ends

// Who is heard without being seen: [months, where, sun (sine of its height), how often, how far away].
// where: f fields and meadows, w woods, r reeds, ponds and rivers, h houses and gardens.
const NEAR = [30, 130], FAR = [120, 350], AWAY = [300, 800];
const HEARD = {
  lark: [[3, 7], 'f', [-.1, 1], 5, NEAR], yellowhammer: [[3, 8], 'f', [0, 1], 3, NEAR], corncrake: [[5, 7], 'f', [-1, .02], 3, FAR], crane: [[3, 10], 'fr', [-.1, .5], 1, AWAY], buzzard: [[3, 8], 'fw', [.1, 1], .7, FAR], raven: [[1, 12], 'fw', [.02, 1], .7, FAR],
  geese: [[10, 3], 'fr', [-1, 1], 3, AWAY], roe: [[5, 8], 'fw', [-1, .15], .7, FAR],
  frog: [[5, 6], 'r', [-1, .7], 5, NEAR], toad: [[5, 6], 'r', [-1, .25], 2, FAR], reedwarbler: [[5, 7], 'r', [-.2, 1], 4, NEAR], nightingale: [[5, 6], 'rw', [-1, .1], 5, FAR], eagle: [[1, 4], 'r', [0, 1], .5, FAR],
  stork: [[4, 8], 'h', [.05, 1], .7, FAR], swallow: [[4, 9], 'h', [0, 1], 3, NEAR], sparrow: [[1, 12], 'h', [.02, 1], 3, NEAR], dove: [[3, 9], 'h', [0, 1], 2, NEAR], starling: [[3, 6], 'h', [0, 1], 1.5, NEAR], wagtail: [[3, 9], 'hr', [0, 1], 1, NEAR], blackbird: [[3, 7], 'hw', [-.12, .3], 5, NEAR],
  chaffinch: [[4, 7], 'wh', [0, 1], 3, NEAR], chiffchaff: [[4, 8], 'w', [0, 1], 2, NEAR], blackcap: [[5, 7], 'wh', [0, 1], 3, NEAR], tit: [[2, 6], 'wh', [0, 1], 2, NEAR], robin: [[3, 10], 'w', [-.12, .3], 3, NEAR], thrush: [[3, 7], 'w', [-.12, .3], 4, NEAR], wren: [[3, 8], 'w', [0, 1], 2, NEAR],
  oriole: [[5, 7], 'w', [0, 1], 2, FAR], pigeon: [[3, 8], 'w', [0, .7], 2, FAR], woodpecker: [[2, 5], 'w', [.05, 1], 1.5, FAR], jay: [[1, 12], 'w', [.05, 1], .7, NEAR], cuckoo: [[5, 6], 'wfr', [-.05, 1], 1.2, FAR],
  owl: [[9, 4], 'wh', [-1, -.1], 2, FAR], deer: [[9, 10], 'w', [-1, .15], 4, AWAY], fox: [[1, 2], 'fw', [-1, -.1], .5, FAR]
};
export const heard = ({month, forest, field, wet, town, sun}) => {
  const here = (forest ? 'w' : town ? 'h' : field ? 'f' : '') + (wet ? 'r' : '');
  return Object.entries(HEARD).filter(([, [[from, to], where, [dark, light]]]) =>
    (from <= to ? month >= from && month <= to : month >= from || month <= to) && [...where].some(w => here.includes(w)) && sun >= dark && sun <= light);
};

export function createSound() {
  let ctx, out, muffle, echoBus, animals, noise, layers, timer = 25, on = false;
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = v => Math.max(0, Math.min(1, v));

  function start() {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0;
    // Water lets only the low tones through.
    muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 20000;
    out.connect(muffle).connect(ctx.destination);
    // Woods and walls answer back: a soft tail, and a few blurred returns.
    echoBus = ctx.createGain();
    echoBus.gain.value = 0;
    const room = ctx.createConvolver(), {sampleRate: rate} = ctx, tail = ctx.createBuffer(2, rate * 3, rate);
    for (const side of [0, 1]) {
      const data = tail.getChannelData(side), walls = Array.from({length: 5}, () => [rnd(.25, 1.6), rnd(.03, .08)]);
      for (let i = 0, soft = 0; i < data.length; i++) {
        const t = i / rate;
        soft += (Math.random() * 2 - 1 - soft) * (.12 + .5 * Math.exp(-t * 2.5));      // the high tones die first
        data[i] = soft * Math.min(1, t / .02) * (Math.exp(-t * 4) + walls.reduce((sum, [at, wide]) => sum + .5 * Math.exp(-at * 1.6 - ((t - at) / wide) ** 2), 0));
      }
    }
    room.buffer = tail;
    echoBus.connect(room).connect(out);
    animals = ctx.createGain();
    animals.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i++) {
      brown = (brown + (Math.random() * 2 - 1) * .08) * .985;
      data[i] = brown + (Math.random() * 2 - 1) * .12;
    }
    const layer = (type, frequency, q, file) => {
      const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.loop = true;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(out);
      if (file) load(file).then(water => { src.buffer = water; src.loopStart = .1; src.loopEnd = .1 + LOOP; src.start(0, rnd(0, LOOP)); levels.set(gain.gain, {value: 0, from: 0, at: 0, time: 1}); }, () => {});
      else { src.buffer = noise; src.start(0, rnd(0, 3)); }
      return {filter, gain: gain.gain};
    };
    layers = {wind: layer('lowpass', 450, .7), leaves: layer('highpass', 3200, .5),
      stream: layer('highpass', 90, .5, 'stream'), rain: layer('bandpass', 2200, .4), fire: layer('lowpass', 420, .5), lap: layer('bandpass', 420, .5)};
    for (const ground in STEPS) load(`step_${ground}`).then(eight => { paces[ground] = eight; }, () => {});
  }

  // Firefox does not follow the level of a sound that is not playing yet and would begin it at full loudness,
  // so every change starts from a value worked out here.
  const levels = new Map();
  function level(param, value, time = .6) {
    const now = ctx.currentTime, last = levels.get(param), from = last ? last.value + (last.from - last.value) * Math.exp((last.at - now) / last.time) : param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    param.setTargetAtTime(value, now, time);
    levels.set(param, {value, from, at: now, time});
  }

  // One gliding tone: the building block of every voice.
  function tone({at = 0, f, to = f, dur, gain = .1, type = 'sine', pan = 0, vibrato = 0, rate = 30, filter, echo = 1}) {
    const t = ctx.currentTime + at, osc = ctx.createOscillator(), amp = ctx.createGain(), side = ctx.createStereoPanner();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    if (vibrato) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = rate;
      depth.gain.value = vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur);
    }
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + Math.min(.03, dur / 3));
    amp.gain.setTargetAtTime(0, t + dur * .7, dur * .1);
    let node = osc;
    if (filter) {
      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = filter;
      node = osc.connect(f2);
    }
    side.pan.value = pan;
    node.connect(amp).connect(side).connect(out);
    if (echo) side.connect(echoBus);
    osc.start(t);
    osc.stop(t + dur + .1);
  }

  function click({at = 0, f = 2000, q = 3, dur = .04, gain = .2, pan = 0, dry}) {
    const t = ctx.currentTime + at, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
    const amp = ctx.createGain(), side = ctx.createStereoPanner();
    src.buffer = noise;
    filter.type = 'bandpass';
    filter.frequency.value = f;
    filter.Q.value = q;
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(.001, t + dur);
    side.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(filter).connect(amp).connect(side).connect(out);
    if (!dry) side.connect(echoBus);
    src.start(t, rnd(0, 3), dur + .05);
  }

  const paces = {};
  let pace = 0;
  const loaded = {}, load = file => loaded[file] ??= fetch(`voices/${file}.mp3`).then(r => r.arrayBuffer()).then(data => ctx.decodeAudioData(data));
  // A recording; far: metres to the animal. With the distance its voice grows quiet and dull, and more of it comes back from the woods.
  async function voice(kind, pan = 0, far = 10) {
    if (!CLIPS[kind]) return 0;
    const [count, gain] = CLIPS[kind], file = kind + (1 + Math.floor(Math.random() * count));
    let buffer;
    try { buffer = await load(file); } catch { delete loaded[file]; return 0; }
    const src = ctx.createBufferSource(), air = ctx.createBiquadFilter(), amp = ctx.createGain(), side = ctx.createStereoPanner(), back = ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rnd(.985, 1.015);
    air.type = 'lowpass';
    air.frequency.value = 14000 / (1 + far / 110);
    amp.gain.value = gain * rnd(.7, 1.1) / (1 + far / 12);
    side.pan.value = pan;
    back.gain.value = .5 + far / 60;
    src.connect(air).connect(amp).connect(side).connect(animals);
    side.connect(back).connect(echoBus);
    src.start();
    return buffer.duration;
  }

  // One step: any of the eight recorded on this ground but the last one, never twice at the same pitch and loudness.
  function step(ground, weight, pan) {
    if (!paces[ground]) return;
    const src = ctx.createBufferSource(), soft = ctx.createBiquadFilter(), amp = ctx.createGain(), side = ctx.createStereoPanner(), back = ctx.createGain();
    pace = (pace + 1 + Math.floor(rnd(0, 7))) % 8;
    src.buffer = paces[ground];
    src.playbackRate.value = rnd(.93, 1.05);
    // A light step is duller as well as quieter.
    soft.type = 'lowpass';
    soft.frequency.value = 1400 + 3000 * weight;
    amp.gain.value = STEPS[ground] * weight * rnd(.7, 1);
    side.pan.value = pan;
    back.gain.value = .3;
    src.connect(soft).connect(amp).connect(side).connect(out);
    side.connect(back).connect(echoBus);
    src.start(0, pace * SLOT + .03, SLOT - .04);
  }
  // A rush of water: noise that swells and dies away while its colour moves from f[0] through f[1] to f[2].
  function rush({at = 0, type = 'bandpass', f, q = .5, rise, dur, gain, pan = 0}) {
    const t = ctx.currentTime + at, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain(), side = ctx.createStereoPanner();
    src.buffer = noise;
    src.loop = true;
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f[0], t);
    filter.frequency.exponentialRampToValueAtTime(f[1], t + rise);
    filter.frequency.exponentialRampToValueAtTime(f[2], t + dur);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + rise);
    amp.gain.setTargetAtTime(0, t + rise, (dur - rise) / 4);
    side.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(filter).connect(amp).connect(side).connect(out);
    src.start(t, rnd(0, 3));
    src.stop(t + dur + .1);
  }
  // Drops falling back, fewer and fewer.
  function drops(count, from, to, gain, pan) {
    for (let i = 0; i < count; i++) {
      const k = Math.random() ** 1.7;
      click({at: from + (to - from) * k, f: rnd(700, 3400), q: rnd(1, 3), dur: rnd(.015, .06), gain: gain * rnd(.25, 1) * (1 - .6 * k), pan: pan + rnd(-.35, .35), dry: true});
    }
  }
  function splash(force, pan = 0) {
    rush({type: 'lowpass', f: [900, 1500, 260], rise: .025, dur: .5 + .6 * force, gain: .4 + .8 * force, pan});
    rush({at: .02, f: [1500, 3200, 1300], rise: .05, dur: .4 + .7 * force, gain: .25 + .6 * force, pan});
    drops(8 + force * 26, .1, .6 + force * .9, .12 + .2 * force, pan);
  }
  // Swimming: the arms part the water quietly, the legs push it away harder.
  function stroke(force, kick, pan = 0) {
    const loud = (.6 + .4 * force) * rnd(.8, 1.15), tone_ = rnd(.88, 1.14), f = (...a) => a.map(v => v * tone_);
    if (kick) {
      rush({type: 'lowpass', f: f(260, 720, 200), rise: .13, dur: 1.15, gain: .5 * loud, pan});
      rush({at: .04, f: f(800, 1700, 700), rise: .16, dur: .95, gain: .3 * loud, pan});
      drops(7, .25, 1.1, .07 * loud, pan);
    } else {
      rush({type: 'lowpass', f: f(220, 520, 190), rise: .24, dur: 1, gain: .34 * loud, pan: pan - .15});
      rush({at: .06, f: f(900, 1500, 800), rise: .26, dur: .85, gain: .15 * loud, pan: pan + .15});
      drops(5, .35, 1, .05 * loud, pan);
    }
  }

  // Seconds of silence between two voices: long and uneven, shortest at dawn and dusk in spring.
  function pause({sun, month}) {
    const spring = month > 3 && month < 8, mean = (sun < -.12 ? 150 : spring && sun < .25 ? 50 : spring ? 85 : month > 10 || month < 3 ? 190 : 130);
    return 18 + Math.min(4, -Math.log(1 - Math.random())) * mean;
  }

  return {
    get on() { return on; },
    // How loud, from 0 to 1.
    async set(volume) {
      const first = !ctx;
      if (first) start();
      on = volume > 0;
      // The very first sound rises slowly out of the silence.
      level(out.gain, volume * volume * 1.6, first ? 1.5 : .1);
      await ctx.resume();
    },
    // Some first keys do not count for the browser: try again until it plays. Returns whether it does.
    wake() {
      if (on && ctx.state !== 'running') ctx.resume();
      return ctx.state === 'running';
    },
    // Air leaves the diver's mouth.
    bubbles() { if (on) for (let i = 0; i < 9; i++) { const f = rnd(190, 420); tone({at: i * .075 + rnd(0, .05), f, to: f * rnd(1.5, 2.3), dur: rnd(.05, .11), gain: rnd(.05, .13), pan: rnd(-.2, .2), echo: 0}); } },
    // env: {above, speed, forest, field, wet, town, stream (metres to a brook or river), fire, swim, under, sun, month, winter, wind, rain}
    // Nothing plays without a reason: in a sheltered place on a fine day it is quiet between the birds.
    update(dt, env) {
      if (!on) return;
      level(muffle.frequency, env.under ? 480 : 20000, .08);
      const t = ctx.currentTime + 24, storm = clamp(env.wind - 1.25), open = env.forest || env.town ? .4 : 1;
      // Gusts come and go; only in bad weather there are no lulls between them. The first seconds are a lull.
      const gust = clamp(.25 + .5 * Math.sin(t * .23) + .35 * Math.sin(t * .61 + 1) + .15 * Math.sin(t * 1.7 + 2) + (env.wind - 1) * .7);
      const blow = (clamp(env.wind - .5) * .05 + storm * .36) * open * gust, flight = env.above > 3 ? clamp((env.speed - 14) / 60) * .045 : 0;
      level(layers.wind.gain, blow + flight, flight ? 2.5 : .9);
      level(layers.wind.filter.frequency, 190 + 240 * gust, 1);
      level(layers.leaves.gain, env.forest && env.above < 40 && !env.winter ? .012 * gust * clamp(env.wind - .8) : 0, 1);
      level(layers.rain.gain, env.winter || env.above > 200 ? 0 : env.rain * .1);
      // The rivers here are slow: they are heard only close by.
      level(layers.stream.gain, clamp(1 - Math.hypot(env.stream, env.above) / 22) ** 2 * (env.winter ? .01 : .035) * (.85 + .15 * Math.sin(t * 2.3) * Math.sin(t * .9)));
      level(layers.lap.gain, env.swim && !env.under ? .06 + .03 * Math.sin(t * 1.7) + .02 * Math.sin(t * 2.9 + 1) : 0, .4);
      // The fire hums and its wood cracks.
      level(layers.fire.gain, env.fire * (.14 + .04 * Math.sin(t * 5.3) * Math.sin(t * 2.1)), .2);
      if (env.fire > .02 && Math.random() < dt * 6) for (let i = 0, k = Math.random() < .25 ? 5 : 1; i < k; i++) click({at: i * rnd(.01, .05), f: rnd(1300, 5200), q: 1.6, dur: rnd(.008, .03), gain: env.fire * rnd(.15, .8), pan: rnd(-.25, .25), dry: true});
      level(echoBus.gain, env.forest ? .25 : .1, 1);
      level(animals.gain, env.under ? 0 : 1);
      if ((timer -= dt) < 0) {
        timer = pause(env);
        // They keep quiet in bad weather.
        if (env.above < 80 && !env.under && !env.rain && env.wind < 1.8) {
          const list = heard(env);
          let r = Math.random() * list.reduce((sum, [, rule]) => sum + rule[3], 0);
          const chosen = list.find(([, rule]) => (r -= rule[3]) <= 0);
          if (chosen) voice(chosen[0], rnd(-.8, .8), rnd(...chosen[1][4])).then(long => { timer += long; });
        }
      }
    },
    thunder(distance) {
      if (!on) return;
      const delay = distance / 343, near = Math.max(0, 1 - distance / 5500), long = 2.5 + distance / 900, count = 14;
      // From close by a crack comes first; from afar only the low rolling is left.
      if (near > .55) for (let i = 0; i < 4; i++) click({at: delay + i * rnd(.03, .09), f: rnd(500, 1500), q: .5, dur: rnd(.12, .35), gain: 1.3 * near, pan: rnd(-.3, .3)});
      for (let i = 0; i < count; i++) {
        const t = i / count;
        click({at: delay + t * long + rnd(0, .3), f: rnd(45, 110 + 150 * near), q: .6, dur: rnd(.9, 2.2), gain: (.45 + .8 * near) * (1 - t * .8) * rnd(.6, 1.2), pan: rnd(-.6, .6)});
      }
    },
    step(...a) { if (on) step(...a); },
    splash(...a) { if (on) splash(...a); },
    stroke(...a) { if (on) stroke(...a); },
    voice(...a) { if (on) voice(...a); }
  };
}
