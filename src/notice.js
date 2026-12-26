// The name of the place one has just come to, shown at the top for a moment.
import {lineDistance} from './geo.js';

// How near one has to be, in metres; rivers and streets are taken from their lines.
const NEAR = {village: 450, part: 260, hill: 110, lake: 150, church: 60, palace: 90, cemetery: 50, public: 40, nature: 70, sight: 45}, RIVER = 45, STREET = 12;
// Seconds between two names on foot and in the air, and away from a place before its name comes back.
const GAP = 8, FLYING = 16, AGAIN = 240;
// From the air only the big things count.
const HIGH = 60, big = p => ['lake', 'village', 'palace', 'hill'].includes(p.k);

// rivers, streets: [{n, p}].
export function whereabouts({places, rivers, streets}) {
  const seen = [places, places.filter(big)], home = p => p.k === 'village' || p.k === 'part';
  // Towns are larger than villages.
  const reach = p => p.k === 'village' ? Math.max(NEAR.village, Math.min(1100, 14 * Math.sqrt(p.m || 0))) : NEAR[p.k];
  // above: metres over the ground; from high up everything counts as near sooner.
  return (x, n, above = 0) => {
    const air = above > HIGH ? 1 : 0, far = Math.min(3, 1 + above / 250);
    const nearest = list => { let name = null, best = 1; for (const [d, n] of list) if (d < best) { best = d; name = n; } return name; };
    const stand = test => nearest(seen[air].filter(test).map(p => [Math.hypot(p.x - x, p.y - n) / (reach(p) * far), p.n])), line = (list, wide) => nearest(list.map(v => [lineDistance(x, n, v.p) / wide, v.n]));
    // What stands here comes before the river, the street and the village around it.
    return stand(p => !home(p)) || line(rivers, air ? RIVER * 2 : RIVER) || !air && line(streets, STREET) || stand(home);
  };
}

// Returns what to call a few times per second; time in seconds.
export function createNotice(where, show) {
  const last = new Map();
  let here = null, since = 0, free = 0, from = [0, 0];
  return (time, x, n, above) => {
    // After a journey the name comes at once, even if it was seen a moment ago.
    if (Math.hypot(x - from[0], n - from[1]) > 300) { last.clear(); free = 0; }
    from = [x, n];
    const name = where(x, n, above);
    if (name !== here) { here = name; since = time; }
    if (!name) return;
    if (time - (last.get(name) ?? -Infinity) < AGAIN) return void last.set(name, time);
    if (time - since < 1 || time < free) return;
    last.set(name, time);
    free = time + (above > HIGH ? FLYING : GAP);
    show(name);
  };
}
