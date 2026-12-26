"""What covers the ground, cell by cell: crops from the farmers' declarations, everything else from BDOT10k.

Two planes: the kind (its place in KINDS; WATER | depth code for water) and one more number: on fields the direction
of the rows (0-255 for half a turn), elsewhere the height of the trees above the cell in metres."""
import re
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from osgeo import gdal, ogr
from scipy import ndimage
from config import CELL, W, H
from fetch_gugik import PHOTO
import geo, rasters

# The first is ground that nobody tends. src/crops.js knows how each of them looks from month to month.
KINDS = ['rough', 'wheat', 'winterbarley', 'spring', 'rape', 'maize', 'silage', 'bean', 'pea', 'beet', 'potato', 'ley', 'clover',
         'mustard', 'phacelia', 'sunflower', 'flax', 'fallow', 'arable', 'meadow', 'leafy', 'conifer', 'mixed', 'thicket',
         'orchard', 'allotment', 'garden', 'yard', 'pit', 'marsh', 'reed', 'pitch', 'lawn', 'sand', 'built']
K = {name: k for k, name in enumerate(KINDS)}
FIELDS = range(K['wheat'], K['arable'] + 1)
WATER = 128
# The new beach on Lake Kuksy, between the water and the wall behind it: no map has it yet. Read off the photo of 2025.
BEACH = ogr.CreateGeometryFromWkt('POLYGON((7899 7152, 7908.5 7141, 7921 7149.2, 7922.5 7160.3, 7930.7 7165.4, 7942.2 7174.8, 7949.3 7186.2, 7955.2 7196.4, 7956.5 7206, 7958 7216, '
                                  '7953 7222, 7945 7220, 7939 7210, 7934 7197, 7927 7184, 7915 7172, 7904 7161, 7899 7152))')
# Crop names of the declarations; the first pattern that fits wins.
CROPS = [('silage', 'kukurydza na kiszonk|kukurydza na zielon'), ('maize', 'kukurydza|sorgo|sudańska'), ('rape', 'rzep'), ('winterbarley', 'jęczmień ozimy'),
         ('pea', 'groch|grosz|peluszka|wyka|strączkowo|bobowatych ze zbożami'), ('bean', 'bobik|bób|fasola|łubin|soja'), ('beet', 'burak'),
         ('wheat', '(pszenica|pszenżyto|żyto|owies|orkisz).*ozim|żyto$'), ('spring', 'pszenica|pszenżyto|żyto|jęczmień|owies|orkisz|zbożow|proso|gryka'),
         ('clover', 'lucern|koniczyn|bobowat|nostrzyk|seradela'), ('mustard', 'gorczyca'), ('phacelia', 'facelia|ogórecznik'), ('sunflower', 'słonecznik|topinambur'), ('flax', '^len '),
         ('fallow', 'ugór|ugorze|ugorowan|bioróżnorodno|miododaj'), ('meadow', '^tuz|trwał'), ('ley', 'traw|życica|kostrzewa|tymotka|kupkówka'),
         ('orchard', 'sad|jabłoń|grusza|śliw|wiśni|czereśni|malin|porzecz|leszczyn|orzech|borówk|aroni|wierzba|miskant|szkółk|truskawk'),
         ('potato', '.')]


def crop(name):
    return K[next(kind for kind, pattern in CROPS if re.search(pattern, name.lower()))]


class Canvas:
    """Rasters on the working grid that polygons are burnt into; row 0 is the south."""
    def __init__(self, cell=CELL):
        self.shape, self.transform = (round(H * CELL / cell), round(W * CELL / cell)), (-CELL / 2, cell, 0, -CELL / 2, 0, cell)

    def burn(self, shapes, kind=gdal.GDT_Byte, touched=False):
        """shapes: [(geometry, value)]; later ones win."""
        mem = gdal.GetDriverByName('MEM').Create('', self.shape[1], self.shape[0], 1, kind)
        mem.SetGeoTransform(self.transform)
        source = ogr.GetDriverByName('Memory').CreateDataSource('v')
        layer = source.CreateLayer('p', geom_type=ogr.wkbUnknown)
        layer.CreateField(ogr.FieldDefn('v', ogr.OFTReal))
        for g, value in shapes:
            f = ogr.Feature(layer.GetLayerDefn())
            f.SetGeometry(g)
            f.SetField(0, value)
            layer.CreateFeature(f)
        gdal.RasterizeLayer(mem, [1], layer, options=['ATTRIBUTE=v'] + (['ALL_TOUCHED=TRUE'] if touched else []))
        return mem.ReadAsArray()


def grid_of(x, y):
    """Texture of one square of the photo: the structure tensor, summed over the cells of the grid."""
    a = rasters.read('photo', x, y, x + PHOTO, y + PHOTO).astype(np.float32).mean(0)
    a = ndimage.gaussian_filter(a, .8)
    gy, gx = np.gradient(a - ndimage.gaussian_filter(a, 6))
    k = round(CELL * 2)
    n = a.shape[0] // k
    cut = lambda q: q[:n * k, :n * k].reshape(n, k, n, k).sum((1, 3))
    return x, y, np.stack([cut(gx * gx), cut(gy * gy), cut(gx * gy)])


def rows(fields):
    """Direction of the rows of every field (radians from east, 0 to pi): from the photo where they show, else along its longest side."""
    label = Canvas().burn([(g, k + 1) for k, g in enumerate(fields)], gdal.GDT_Int32)
    label[ndimage.minimum_filter(label, 7) != ndimage.maximum_filter(label, 7)] = 0
    sums, count = np.zeros((3, len(fields) + 1)), int(PHOTO / CELL)
    squares = [(x, y) for x in range(0, int(W * CELL), PHOTO) for y in range(0, int(H * CELL), PHOTO)
               if x + PHOTO <= W * CELL and y + PHOTO <= H * CELL]
    with ProcessPoolExecutor(24) as pool:
        for x, y, t in pool.map(grid_of, *zip(*squares), chunksize=4):
            i, j = round(x / CELL), round(y / CELL)
            part = label[j:j + count, i:i + count]
            t = t[:, :part.shape[0], :part.shape[1]]
            part = part[:t.shape[1], :t.shape[2]]
            for m in range(3):
                sums[m] += np.bincount(part.ravel(), t[m].ravel(), len(fields) + 1)
    out, seen = [], 0
    for k, g in enumerate(fields):
        xx, yy, xy = sums[:, k + 1]
        clear = np.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-9)
        sides = {}
        for (ax, ay), (bx, by) in zip(pts := [p for q in geo.polygons(g) for p in geo.points(q)], pts[1:]):
            a = np.arctan2(by - ay, bx - ax) % np.pi
            sides[round(a * 36 / np.pi) % 36] = sides.get(round(a * 36 / np.pi) % 36, 0) + np.hypot(bx - ax, by - ay) * np.exp(2j * a)
        longest = np.angle(max(sides.values(), key=abs)) / 2 % np.pi if sides else 0
        seen += clear > .12
        out.append((.5 * np.arctan2(2 * xy, xx - yy) + np.pi / 2) % np.pi if clear > .12 else longest)
    print(f'rows: {seen} of {len(fields)} fields from the photo')
    return out


def cover(houses):
    """The two planes, with water still missing, and the declared fields [(geometry, kind)]. houses: plans of all buildings."""
    crops = [(g, crop(a['roslina'])) for g, a in geo.features('crops') if g.Area() > 60]
    fields = [g for g, k in crops if k in FIELDS]
    turn = rows(fields)
    c = Canvas()
    by = lambda name, test, kind: [(g, K[kind]) for g, a in geo.bdot(name) if test(a)]
    everything = lambda a: True
    use = lambda *words: lambda a: any(w in (a.get('RODZAJ') or '') for w in words)
    shapes = by('PTTR_A', use('uprawa'), 'arable') + sorted(crops, key=lambda q: -q[0].Area())
    shapes += [(g, K[{'liściasty': 'leafy', 'iglasty': 'conifer', 'mieszany': 'mixed'}[a['KATEGORIA']] if a['RODZAJ'] != 'zagajnik' else 'thicket']) for g, a in geo.bdot('PTLZ_A')]
    shapes += by('PTRK_A', everything, 'thicket') + by('PTUT_A', use('sad', 'plantacja', 'szkółka'), 'orchard') + by('PTUT_A', use('ogródki'), 'allotment')
    shapes += [(g, K['yard' if 'twardy' in (a.get('ROSLINNOSC') or '') else 'garden']) for g, a in geo.bdot('PTZB_A')]
    shapes += by('PTNZ_A', everything, 'yard') + by('PTWZ_A', everything, 'pit') + by('PTSO_A', everything, 'pit')
    shapes += by('KUSC_A', everything, 'lawn') + by('KUSK_A', everything, 'lawn') + by('OIMK_A', everything, 'marsh') + by('OISZ_A', everything, 'reed')
    shapes += [(g, K['pitch' if a['RODZAJ'] == 'plac sportowy' else 'lawn']) for g, a in geo.bdot('BUSP_A')]
    shapes += [(g, K['yard' if a['MATERIALNAWIERZCHNI'] not in ('grunt naturalny',) else 'rough']) for g, a in geo.bdot('PTPL_A')]
    shapes.append((BEACH, K['sand']))
    kind = c.burn(shapes)
    more = c.burn([(g, round(a / np.pi * 256) % 256) for g, a in zip(fields, turn)])
    # Strips of arable land that nobody has declared are edges, ditches and headlands.
    bare = kind == K['arable']
    kind[bare & ~ndimage.binary_opening(bare, np.ones((3, 3)))] = K['rough']
    kind[c.burn([(g, 1) for g in houses]) > 0] = K['built']
    more[~np.isin(kind, FIELDS)] = 0
    return kind, more, crops
