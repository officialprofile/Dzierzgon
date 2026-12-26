// How every kind of ground looks from month to month: its colour, what stands on it and how high.
// The fields are those that farmers declared for 2026. What is sown after the harvest nobody knows yet:
// from October to December every harvested field shows a young winter crop, the commonest one here.
// No three.js here: the worker in grower.js uses it too.

// A state: colour of the field from above (linear), height of the plants in metres, their shape (PLANTS in flora.js), share of
// the soil that they cover, distance between the rows in metres (0: none), whether wheel tracks run through it.
const state = (colour, tall = 0, plant = null, cover = 0, gap = 0, tracks = 0) => ({colour, tall, plant, cover, gap, tracks});
const soil = state([.112, .083, .057], 0, null, 0, .35), stubble = state([.29, .228, .125], .13, 'stubble', .66, .25, .5), tilled = state([.128, .096, .066], 0, null, 0, 1.4);
const sprout = state([.098, .1, .046], .07, 'grass', .3, .25, .3), young = state([.078, .112, .036], .11, 'grass', .55, .25, .7);
const maizeStubble = state([.2, .155, .098], .2, 'stubble', .12, .75);
const cereal = (ears, ripe) => [young, young, young, state([.062, .124, .03], .2, 'blades', .8, .25, 1), state([.056, .132, .034], .45, 'blades', 1, .25, 1), state(...ears), state(...ripe)];

const CROPS = {
  wheat: [...cereal([[.1, .15, .056], .82, 'ears', 1, .25, 1], [[.29, .228, .085], .88, 'ears', 1, .25, 1]), stubble, tilled, sprout, young, young],
  winterbarley: [...cereal([[.23, .205, .083], .85, 'ears', 1, .25, 1], [[.36, .285, .13], .8, 'ears', 1, .25, 1]), stubble, tilled, sprout, young, young],
  spring: [soil, soil, soil, sprout, state([.062, .132, .032], .3, 'blades', .9, .25, .8), state([.082, .145, .045], .72, 'ears', 1, .25, 1), state([.19, .19, .072], .8, 'ears', 1, .25, 1), state([.36, .275, .12], .8, 'ears', 1, .25, 1), stubble, sprout, young, young],
  rape: [state([.052, .088, .038], .12, 'leafy', .75, .25, .7), state([.052, .088, .038], .12, 'leafy', .75, .25, .7), state([.05, .095, .036], .16, 'leafy', .8, .25, .7), state([.07, .135, .03], .6, 'rape', 1, .25, .8), state([.55, .455, .018], 1.3, 'rape', 1, 0, 1),
    state([.098, .148, .052], 1.4, 'pods', 1, 0, 1), state([.225, .178, .09], 1.35, 'pods', 1, 0, 1), stubble, tilled, sprout, young, young],
  maize: [maizeStubble, maizeStubble, soil, tilled, state([.105, .095, .05], .12, 'leafy', .15, .75), state([.074, .115, .036], .75, 'maize', .6, .75), state([.052, .118, .028], 2.1, 'maize', 1, .75), state([.07, .12, .034], 2.65, 'maize', 1, .75),
    state([.12, .13, .048], 2.6, 'maize', 1, .75), state([.25, .195, .105], 2.4, 'maize', 1, .75), maizeStubble, maizeStubble],
  bean: [soil, soil, soil, sprout, state([.062, .115, .042], .35, 'bean', .7, .25, .7), state([.06, .12, .042], 1, 'bean', 1, 0, 1), state([.066, .122, .044], 1.25, 'bean', 1, 0, 1), state([.085, .064, .046], 1.1, 'bean', 1, 0, 1), stubble, sprout, young, young],
  pea: [soil, soil, soil, sprout, state([.075, .14, .045], .32, 'leafy', .9, .25, .8), state([.085, .155, .055], .65, 'bean', 1, 0, 1), state([.23, .205, .09], .45, 'leafy', 1, 0, 1), stubble, tilled, sprout, young, young],
  beet: [soil, soil, soil, tilled, state([.1, .098, .05], .09, 'leafy', .3, .45), state([.055, .118, .03], .38, 'leafy', .9, .45, .5), state([.042, .112, .026], .52, 'leafy', 1, .45, .5), state([.045, .112, .027], .56, 'leafy', 1, .45, .5),
    state([.052, .112, .029], .55, 'leafy', 1, .45, .5), state([.075, .112, .034], .5, 'leafy', 1, .45, .5), soil, soil],
  potato: [soil, soil, soil, tilled, state([.1, .098, .05], .14, 'leafy', .35, .75), state([.05, .112, .03], .45, 'leafy', .9, .75), state([.052, .115, .032], .55, 'leafy', 1, .75), state([.095, .118, .042], .42, 'leafy', .8, .75), tilled, soil, soil, soil],
  mustard: [soil, soil, soil, sprout, state([.07, .135, .036], .35, 'leafy', .9, .25), state([.46, .4, .025], .95, 'rape', 1, 0), state([.2, .175, .085], .95, 'pods', 1, 0), stubble, tilled, sprout, young, young],
  phacelia: [soil, soil, soil, tilled, state([.07, .13, .045], .2, 'leafy', .8, .25), state([.17, .135, .27], .7, 'phacelia', 1, 0), state([.15, .13, .2], .75, 'phacelia', 1, 0), state([.15, .115, .08], .5, 'pods', 1, 0), tilled, sprout, young, young],
  sunflower: [soil, soil, soil, tilled, state([.1, .1, .05], .15, 'leafy', .3, .75), state([.07, .12, .036], .8, 'sunflower', .8, .75), state([.09, .13, .035], 1.5, 'sunflower', 1, .75), state([.3, .24, .035], 1.7, 'sunflower', 1, .75), state([.12, .1, .05], 1.6, 'sunflower', 1, .75), maizeStubble, soil, soil],
  flax: [soil, soil, soil, sprout, state([.08, .15, .06], .25, 'blades', .9, .25), state([.12, .18, .16], .6, 'flax', 1, 0), state([.2, .19, .09], .65, 'flax', 1, 0), stubble, tilled, sprout, young, young]
};
CROPS.silage = [...CROPS.maize.slice(0, 9), maizeStubble, maizeStubble, maizeStubble];
CROPS.arable = CROPS.wheat;

// Grass and everything that is no field: a colour that the shader takes through the seasons (grass: true), or one of its own for every month.
const always = colour => ({colour, tall: 0, plant: null, cover: 1, gap: 0, tracks: 0}), green = (colour, tall, more) => ({...always(colour), tall, plant: 'grass', grass: true, ...more});
// Metres of hay from month to month: it is cut in June and in August.
const HAY = [.1, .1, .1, .16, .42, .2, .32, .16, .24, .18, .12, .1], swath = m => m === 5 || m === 7 ? .5 : 0;
const months = make => Array.from({length: 12}, (_, m) => make(m));
// Woods from above: evergreen, or bare in winter, light in May and golden in October.
const CROWNS = [0, 0, 0, .35, 1, 1, 1, 1, 1, 1, .3, 0], GOLD = [0, 0, 0, 0, 0, 0, 0, .08, .35, 1, .8, 0], mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const wood = needles => months(m => always(mix(mix(mix([.082, .068, .056], [.043, .084, .023], CROWNS[m]), [.21, .125, .028], GOLD[m] * CROWNS[m]), [.024, .048, .024], needles)));
const LAND = {
  rough: () => green([.1, .135, .05], .42), ley: m => green([.076, .15, .036], HAY[m], {gap: swath(m) && 6}), clover: m => ({...always([.052, .125, .034]), tall: HAY[m] * 1.1, plant: 'leafy', cover: .95}), fallow: () => green([.115, .14, .055], .5),
  meadow: m => green([.092, .15, .044], HAY[m] * 1.05, {gap: swath(m) && 7}), orchard: () => green([.085, .142, .042], .14), allotment: () => green([.092, .12, .05], .16), garden: () => green([.086, .142, .043], .1), pitch: () => green([.07, .15, .038], .05), lawn: () => green([.08, .143, .042], .09),
  marsh: () => green([.096, .13, .05], .6), reed: m => ({...always(m > 3 && m < 10 ? [.082, .125, .043] : [.2, .162, .09]), tall: 2, plant: 'reed'}),
  thicket: m => always(mix([.1, .085, .06], [.062, .102, .034], CROWNS[m])),
  yard: () => always([.2, .186, .162]), pit: () => always([.3, .245, .16]), sand: () => always([.36, .31, .215]), built: () => always([.16, .15, .135])
};
const WOODS = {leafy: wood(0), conifer: wood(.9), mixed: wood(.45)};

// kind: a name from KINDS in pipeline/land.py; month: 1-12.
export const look = (kind, month) => CROPS[kind]?.[month - 1] || WOODS[kind]?.[month - 1] || LAND[kind](month - 1);
export const isField = kind => kind in CROPS;

// What stands in a field, in words.
export const NAMES = {wheat: 'pszenica ozima', winterbarley: 'jęczmień ozimy', spring: 'zboże jare', rape: 'rzepak ozimy', maize: 'kukurydza na ziarno', silage: 'kukurydza na kiszonkę', bean: 'bobik', pea: 'groch', beet: 'burak cukrowy', potato: 'warzywa i ziemniaki',
  ley: 'trawy', clover: 'lucerna i koniczyna', mustard: 'gorczyca', phacelia: 'facelia', sunflower: 'słonecznik', flax: 'len', fallow: 'ugór', arable: 'grunt orny', meadow: 'łąka', rough: 'trawa', leafy: 'las liściasty', conifer: 'las iglasty', mixed: 'las mieszany',
  thicket: 'zarośla', orchard: 'sad', allotment: 'ogródki działkowe', garden: 'zabudowa z ogrodami', yard: 'plac', pit: 'wyrobisko', marsh: 'mokradło', reed: 'trzcinowisko', pitch: 'boisko', lawn: 'zieleń urządzona', sand: 'piasek', built: 'zabudowa'};
