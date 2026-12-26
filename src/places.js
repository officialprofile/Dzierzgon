// Names: labels in the view, search, and "what is this place?".
import * as T from 'three';
import {KINDS, hitTerrain, lineDistance} from './geo.js';
import {NAMES} from './crops.js';

// Groups of names in the menu, and how many labels fit on the screen.
export const GROUPS = {village: ['Miejscowości', ['village', 'part']], sight: ['Zabytki', ['palace', 'sight']], church: ['Kościoły', ['church']], cemetery: ['Cmentarze', ['cemetery']],
  public: ['Szkoły i urzędy', ['public']], water: ['Jeziora', ['lake']], nature: ['Wzgórza i przyroda', ['hill', 'nature']]};
export const AMOUNT = {few: ['mało', 10, 58], some: ['średnio', 28, 30], many: ['dużo', 80, 21]};

// [label priority, how far the label stays visible]
const RANK = {village: [4, 9000], part: [1.5, 2000], hill: [2.5, 3000], lake: [4, 7000], church: [2.5, 2200], palace: [3.5, 3500], cemetery: [1, 700], public: [1, 700], nature: [1.5, 1800], sight: [2, 1500]};
// What a click opens within so many metres.
const NEAR = {village: 60, part: 60, hill: 80, lake: 100, church: 35, palace: 60, cemetery: 45, public: 40, nature: 60, sight: 30};
const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l');
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};

export function createPlaces({places, rivers, streets, trails, marks, terrain, camera, controls, gallery, dom}) {
  const lift = terrain.meta.lift;      // see rasters.py
  // Large localities and places with an article come first.
  for (const p of places) {
    p.r = (RANK[p.k]?.[0] || 1) + (p.d ? 2 : 0) + (p.k === 'village' ? Math.log10(1 + (p.m || 0)) : 0);
  }
  // A name hangs over the tower that stands there, not in front of it.
  for (const {p: at} of marks) {
    if (at) for (const p of places) if (Math.hypot(p.x - at[0] / 10, p.y - at[1] / 10) < 25) p.up = Math.max(p.up || 0, at[3] / 10);
  }
  const {height, top} = terrain, pool = [], v = new T.Vector3();
  let visible = [], panels = [], selected = null, shown = new Set(), amount = AMOUNT.some;

  function seen(p) {
    const from = camera.position, y = top(p.x, p.y) + 15, d = Math.hypot(p.x - from.x, p.y + from.z);
    for (let t = 4 / d; t < .97; t += Math.min(Math.max(.015, 40 / d), Math.max(t * .5, 4 / d))) {
      if (height(from.x + (p.x - from.x) * t, -from.z + (p.y + from.z) * t) > from.y + (y - from.y) * t + Math.min(8, d * t * .1)) return false;
    }
    return true;
  }

  // A few times per second: choose which names to show.
  function refresh() {
    const x = camera.position.x, n = -camera.position.z;
    if (!shown.size) return void (visible = []);
    visible = places.map(p => [p, Math.hypot(p.x - x, p.y - n)])
      .filter(([p, d]) => shown.has(p.k) && d < (RANK[p.k]?.[1] || 1000) * (p.d ? 1.3 : 1) * (p.m > 1000 ? 2 : 1) * (amount === AMOUNT.many ? 1.6 : 1))
      .map(([p, d]) => [p, p.r / (600 + d)])
      .sort((a, b) => b[1] - a[1]).slice(0, amount[1] * 3 + 10)
      .map(a => a[0]).filter(p => p === selected || seen(p));
    if (selected && !visible.includes(selected)) visible.unshift(selected);
    panels = dom.panels.map(p => p.getBoundingClientRect()).map(r => [r.left, r.top, r.right, r.bottom]);
  }

  function place() {
    const taken = [];
    let used = 0;
    const w = innerWidth, h = innerHeight, kept = [controls.outline(), ...panels].filter(Boolean);
    for (const p of visible) {
      if (used >= amount[1] || controls.state.under ) break;
      v.set(p.x, top(p.x, p.y) + 12 + (p.up || 0), -p.y).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || (1 - v.y) * h / 2 < 100) continue;
      const sx = (v.x + 1) * w / 2, sy = (1 - v.y) * h / 2, half = 14 + p.n.length * 3.6;
      // Names cover neither the animal or the hiker nor the panels.
      if (kept.some(([l, t, r, b]) => sx + half > l && sx - half < r && sy > t && sy - 38 < b)) continue;
      if (taken.some(([a, b, c]) => Math.abs(a - sx) < c + half && Math.abs(b - sy) < amount[2])) continue;
      taken.push([sx, sy, half]);
      let node = pool[used];
      if (!node) {
        node = pool[used] = el('button', 'label');
        node.append(el('b'), el('small'));
        // Names open with two clicks as everything in the landscape does; with the keyboard at once.
        node.onclick = e => {
          if (!e.detail || node.asked === node.place && e.timeStamp - node.at < 450) show(node.place);
          Object.assign(node, {asked: node.place, at: e.timeStamp});
        };
        dom.labels.append(node);
      }
      used++;
      if (node.place !== p) {
        node.place = p;
        node.dataset.kind = p.k;
        node.children[0].textContent = p.n;
        node.children[1].textContent = p.k === 'village' && p.m ? `${p.m} os.` : '';
      }
      node.style.transform = `translate(-50%,-100%) translate(${sx}px,${sy}px)`;
      node.hidden = false;
    }
    for (let i = used; i < pool.length; i++) pool[i].hidden = true;
  }

  function around(x, n) {
    const near = places.map(p => [p, Math.hypot(p.x - x, p.y - n)]).sort((a, b) => a[1] - b[1]);
    return {near, home: near.find(([p, d]) => p.k === 'village' && d < 3000)?.[0].n};
  }
  // The nearest named line within r metres.
  const along = (lines, x, n, r) => { let best = r, name = null; for (const l of lines) { const d = lineDistance(x, n, l.p); if (d < best) { best = d; name = l.n; } } return name; };

  // The name for an arbitrary point of the map.
  function identify(x, n) {
    const {near, home} = around(x, n), wet = terrain.level(x, n) > 0, lake = wet && near.find(([p, d]) => p.k === 'lake' && d < 1500), place = lake || near.find(([p, d]) => d < NEAR[p.k]);
    if (place && (lake || !along(rivers, x, n, 8))) return {title: place[0].n, place: place[0], home};
    const line = along(rivers, x, n, 12) || along(streets, x, n, 9);
    return {title: line || (wet ? 'woda' : NAMES[terrain.kind(x, n)]) || home || 'bez nazwy', home};
  }

  // How high above the sea the ground lies.
  const above = y => `${(y - lift).toFixed(1).replace('.', ',')} m n.p.m.`;
  const link = (cls, text, href) => Object.assign(el('a', cls, text), {href, target: '_blank', rel: 'noreferrer'});
  // A photograph from Wikimedia Commons with its author and licence.
  function photograph([file, w, h, author, licence], article) {
    const name = encodeURIComponent(file), figure = el('figure'), open = el('button', 'enlarge'), img = el('img');
    open.setAttribute('aria-label', 'Powiększ zdjęcie');
    open.onclick = () => gallery.open([file, w, h, author, licence], article);
    open.append(img);
    img.alt = '';
    img.style.aspectRatio = Math.max(.9, Math.min(2.2, w / h));
    img.onerror = () => figure.remove();
    img.src = `https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=500`;
    figure.append(open, link('', ['fot.', author, '·', licence].filter(Boolean).join(' '), `https://commons.wikimedia.org/wiki/File:${name}`));
    return figure;
  }

  // The card shares its panel with the search field; extra: what goes below the text, photo: what goes above it.
  function card(title, lines, extra, photo) {
    dom.results.replaceChildren();
    dom.card.replaceChildren();
    const close = el('button', 'close');
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    close.setAttribute('aria-label', 'Zamknij');
    close.onclick = hide;
    if (photo) dom.card.append(photo);
    dom.card.append(close, el('h2', '', title));
    for (const [cls, text] of lines) if (text) dom.card.append(el('p', cls, text));
    if (extra) dom.card.append(extra);
    dom.card.hidden = false;
    dom.card.scrollTop = 0;
  }
  function hide() { dom.card.hidden = true; selected = null; }

  function show(p, at) {
    selected = p || null;
    const x = at ? at.x : p.x, n = at ? at.n : p.y;
    const found = p ? {title: p.n, place: p, home: around(x, n).home} : identify(x, n);
    const item = found.place, grows = !item && NAMES[terrain.kind(x, n)];
    const trail = trails.filter(t => t.s.some(s => lineDistance(x, n, s) < 60));
    const extra = el('div', 'actions'), go = el('button', '', 'Przenieś');
    go.onclick = () => { go.blur(); controls.goTo(item?.x ?? x, item?.y ?? n, ...item?.k === 'village' ? [150, 520] : item ? [50, 170] : []); };
    extra.append(go);
    if (item?.wiki) extra.append(link('', 'Wikipedia →', `https://pl.wikipedia.org/wiki/${encodeURIComponent(item.wiki)}`));
    card(found.title, [
      ['kind', [item && (item.t || KINDS[item.k]), above(item ? item.e + lift : height(x, n))].filter(Boolean).join(' · ')],
      ['where', item?.m && `${item.m.toLocaleString('pl')} mieszkańców`],
      ['where', found.home && found.home !== found.title && found.home],
      ['where', grows && grows !== found.title && grows],
      ['desc', item?.d],
      ['trail', trail.length && `szlak: ${[...new Set(trail.map(t => t.n || t.c))].slice(0, 3).join(' · ')}`]
    ], extra, item?.i && photograph(item.i, item.wiki));
  }

  // The ground under a point of the screen.
  function hit(clientX, clientY) {
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(clientX / innerWidth * 2 - 1, 1 - clientY / innerHeight * 2), camera);
    return hitTerrain(top, ray.ray.origin, ray.ray.direction);
  }
  function pick(clientX, clientY) {
    const at = hit(clientX, clientY);
    if (at) show(null, at);
  }

  const index = places.map(p => ({p, key: fold(p.n)}));
  dom.search.addEventListener('input', () => {
    const q = fold(dom.search.value.trim());
    dom.results.replaceChildren();
    hide();
    if (q.length < 2) return;
    // Exact names first, then names with a word that begins so, the important ones before the others.
    const rank = ({p, key}) => (fold(p.n) === q ? 100 : 0) + (` ${key}`.includes(` ${q}`) ? 50 : 0) + p.r;
    index.filter(i => i.key.includes(q)).sort((a, b) => rank(b) - rank(a))
      .slice(0, 8).forEach(({p}) => {
        const b = el('button');
        b.append(el('b', '', p.n), el('small', '', p.t || KINDS[p.k]));
        b.onclick = () => {
          dom.search.value = '';
          dom.search.blur();
          show(p);
        };
        dom.results.append(b);
      });
  });
  dom.search.addEventListener('keydown', e => {
    if (e.key === 'Enter') dom.results.firstChild?.click();
  });

  return {
    refresh, place, hit, pick, show, identify, around, card, hide, photograph, link,
    // groups: which kinds of names to show; size: a key of AMOUNT.
    choose(groups, size) { shown = new Set(groups.flatMap(g => GROUPS[g][1])); amount = AMOUNT[size]; refresh(); }
  };
}
