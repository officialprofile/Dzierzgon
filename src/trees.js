// The trees, in the order of SPECIES in pipeline/trees.py. shape: how they are built (SHAPES in flora.js).
// leaf, gold, bark: colours in summer, in October and of the trunk (linear); keeps: evergreen.
export const TREES = {
  pine: {n: 'Sosna zwyczajna', latin: 'Pinus sylvestris', shape: 'pine', leaf: [.04, .078, .038], bark: [.2, .1, .05], keeps: true,
    d: 'Najczęstsze drzewo tutejszych lasów gospodarczych. Górna część pnia ma cienką, pomarańczową korę. Stare sosny w zwartym lesie mają koronę dopiero wysoko nad ziemią.'},
  spruce: {n: 'Świerk pospolity', latin: 'Picea abies', shape: 'spruce', leaf: [.026, .058, .026], bark: [.085, .062, .045], keeps: true,
    d: 'Na Powiślu i Pojezierzu Iławskim rośnie blisko zachodniej granicy swojego północnego zasięgu. Sadzony w lasach i przy domach.'},
  larch: {n: 'Modrzew europejski', latin: 'Larix decidua', shape: 'spruce', leaf: [.078, .15, .04], gold: [.42, .24, .035], bark: [.11, .075, .055],
    d: 'Jedyne nasze drzewo iglaste, które zrzuca igły na zimę. W październiku złocieje.'},
  oak: {n: 'Dąb szypułkowy', latin: 'Quercus robur', shape: 'leafy', leaf: [.045, .085, .022], gold: [.2, .11, .035], bark: [.095, .08, .062],
    d: 'Dożywa kilkuset lat. Najgrubsze dęby w okolicy są pomnikami przyrody.'},
  beech: {n: 'Buk zwyczajny', latin: 'Fagus sylvatica', shape: 'leafy', leaf: [.04, .092, .02], gold: [.27, .1, .02], bark: [.15, .145, .13],
    d: 'Ma gładką, szarą korę. Powiśle leży blisko wschodniej granicy jego zasięgu. Jesienią liście robią się miedziane.'},
  birch: {n: 'Brzoza brodawkowata', latin: 'Betula pendula', shape: 'leafy', leaf: [.075, .13, .033], gold: [.42, .3, .03], bark: [.52, .5, .46],
    d: 'Szybko zajmuje odłogi i zręby. Biała kora odbija światło i chroni pień przed przegrzaniem.'},
  alder: {n: 'Olsza czarna', latin: 'Alnus glutinosa', shape: 'leafy', leaf: [.034, .078, .026], gold: [.07, .085, .03], bark: [.06, .05, .042],
    d: 'Rośnie nad wodą i na bagnach. Bakterie w jej korzeniach wiążą azot z powietrza. Liście zrzuca zielone.'},
  lime: {n: 'Lipa drobnolistna', latin: 'Tilia cordata', shape: 'leafy', leaf: [.05, .105, .026], gold: [.38, .29, .035], bark: [.1, .085, .07],
    d: 'Drzewo starych alei, parków dworskich i cmentarzy. Kwitnie na przełomie czerwca i lipca i daje pszczołom dużo nektaru.'},
  maple: {n: 'Klon zwyczajny', latin: 'Acer platanoides', shape: 'leafy', leaf: [.045, .1, .024], gold: [.45, .22, .025], bark: [.12, .1, .08],
    d: 'Często sadzony przy drogach. Kwitnie w kwietniu, zanim rozwinie liście, więc korona robi się wtedy żółtozielona.'},
  ash: {n: 'Jesion wyniosły', latin: 'Fraxinus excelsior', shape: 'leafy', leaf: [.045, .095, .03], gold: [.2, .2, .04], bark: [.14, .13, .11],
    d: 'Liście rozwija jako jedno z ostatnich drzew, dopiero w maju. Od lat dziewięćdziesiątych XX wieku atakuje go grzyb, przez który zamierają młode pędy.'},
  hornbeam: {n: 'Grab pospolity', latin: 'Carpinus betulus', shape: 'leafy', leaf: [.04, .09, .024], gold: [.35, .24, .03], bark: [.13, .125, .115],
    d: 'Znosi cień, dlatego tworzy niższe piętro lasów dębowych. Drewno ma bardzo twarde i ciężkie.'},
  poplar: {n: 'Topola', latin: 'Populus', shape: 'leafy', leaf: [.055, .1, .035], gold: [.36, .28, .04], bark: [.14, .13, .1],
    d: 'Rośnie najszybciej ze wszystkich tutejszych drzew. Sadzono ją rzędami przy drogach i kanałach jako osłonę od wiatru.'},
  willow: {n: 'Wierzba', latin: 'Salix', shape: 'leafy', leaf: [.075, .115, .055], gold: [.26, .22, .05], bark: [.1, .085, .065],
    d: 'Drzewo rowów i brzegów rzek na Żuławach. Ogławiana wypuszcza pęk nowych gałęzi z grubej głowy.'},
  apple: {n: 'Drzewo owocowe', latin: 'Malus domestica', shape: 'leafy', leaf: [.055, .1, .035], gold: [.2, .16, .04], bark: [.1, .085, .07],
    d: 'Jabłonie, śliwy i czereśnie rosną w ogrodach i przy dawnych siedliskach, czasem jeszcze długo po tym, jak znikną domy.'},
  thuja: {n: 'Żywotnik zachodni (tuja)', latin: 'Thuja occidentalis', shape: 'spruce', leaf: [.038, .078, .03], bark: [.1, .07, .05], keeps: true,
    d: 'Pochodzi z Ameryki Północnej. Sadzona przy domach i na cmentarzach, zwykle jako żywopłot.'},
  chestnut: {n: 'Kasztanowiec zwyczajny', latin: 'Aesculus hippocastanum', shape: 'leafy', leaf: [.04, .092, .022], gold: [.3, .16, .03], bark: [.1, .08, .06],
    d: 'Pochodzi z Bałkanów. Kwitnie w maju. Liście często brązowieją już latem, bo zjadają je od środka larwy szrotówka kasztanowcowiaczka.'},
  bush: {n: 'Krzewy', latin: 'Prunus spinosa', shape: 'bush', leaf: [.055, .1, .034], gold: [.22, .13, .035], bark: [.08, .062, .05],
    d: 'Tarnina, głóg, bez czarny i młode wierzby. Śródpolne zarośla dają schronienie ptakom, sarnom i zającom.'}
};
export const SPECIES = Object.keys(TREES);

// The trees of the commune: x and north in metres, height and radius of the crown in metres, number of the species.
// They are sorted by strips of 8 m from south to north and from west to east within a strip (see write() in pipeline/trees.py).
const STRIP = 8;
export function unpackTrees(buffer) {
  const count = new Uint32Array(buffer, 0, 1)[0], b = new Uint8Array(buffer);
  let at = 4;
  const take = n => b.subarray(at, at += n), low = take(count), high = take(count), up = take(count), strips = new DataView(buffer, at, 4).getUint32(0, true);
  at += 4;
  const start = new Uint32Array(strips + 1), view = new DataView(buffer, at, strips * 4);
  for (let k = 0; k < strips; k++) start[k + 1] = start[k] + view.getUint32(k * 4, true);
  at += strips * 4;
  const h = take(count), r = take(count), species = take(count), x = new Float32Array(count), n = new Float32Array(count);
  for (let s = 0; s < strips; s++) for (let k = start[s], e = 0; k < start[s + 1]; k++) { e = e + (low[k] | high[k] << 8) & 65535; x[k] = e / 3; n[k] = s * STRIP + up[k] / 3; }
  return indexed({x, n, h, r, species, start});
}
// visit(k) for every tree in a rectangle.
export function indexed(trees) {
  const {x, n, start} = trees;
  return {...trees, within(x0, n0, x1, n1, visit) {
    for (let s = Math.max(0, Math.floor(n0 / STRIP)); s <= Math.min(start.length - 2, Math.floor(n1 / STRIP)); s++) {
      let a = start[s], b = start[s + 1];
      const end = b;
      while (a < b) { const m = a + b >> 1; if (x[m] < x0) a = m + 1; else b = m; }
      for (; a < end && x[a] < x1; a++) if (n[a] >= n0 && n[a] < n1) visit(a);
    }
  }};
}
