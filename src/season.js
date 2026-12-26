// What the land looks like month by month; the fields have a calendar of their own in crops.js.
// snow: height in metres above which it lies (all of the land, patches of it in December); gold: autumn colours; dry: withered grass; fresh: the light green of spring;
// leaves: how far the trees are out (the last four 0-1).
export const MONTHS = [
  {n: 'styczeń', snow: -160, gold: 0, dry: .9, fresh: 0, leaves: 0},
  {n: 'luty', snow: -160, gold: 0, dry: 1, fresh: 0, leaves: 0},
  {n: 'marzec', snow: 3000, gold: 0, dry: .85, fresh: 0, leaves: 0},
  {n: 'kwiecień', snow: 3000, gold: 0, dry: .3, fresh: .5, leaves: .3},
  {n: 'maj', snow: 3000, gold: 0, dry: 0, fresh: 1, leaves: 1},
  {n: 'czerwiec', snow: 3000, gold: 0, dry: 0, fresh: .5, leaves: 1},
  {n: 'lipiec', snow: 3000, gold: 0, dry: .12, fresh: .1, leaves: 1},
  {n: 'sierpień', snow: 3000, gold: .05, dry: .22, fresh: 0, leaves: 1},
  {n: 'wrzesień', snow: 3000, gold: .25, dry: .12, fresh: 0, leaves: 1},
  {n: 'październik', snow: 3000, gold: 1, dry: .2, fresh: 0, leaves: .9},
  {n: 'listopad', snow: 3000, gold: .9, dry: .5, fresh: 0, leaves: .2},
  {n: 'grudzień', snow: 60, gold: 0, dry: .8, fresh: 0, leaves: 0}
];
