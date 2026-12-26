"""Every tree of the surface model at its own place: height and crown from laser scanning, species from the forest data,
from the register of natural monuments, or from the kind of place it stands in."""
import gzip, os
import numpy as np
from scipy import ndimage
from config import OUT, CELL, W, H
from land import K, Canvas
import geo, waters

# src/trees.js has the same list.
SPECIES = ['pine', 'spruce', 'larch', 'oak', 'beech', 'birch', 'alder', 'lime', 'maple', 'ash', 'hornbeam', 'poplar', 'willow', 'apple', 'thuja', 'chestnut', 'bush']
S = {name: k for k, name in enumerate(SPECIES)}
CODES = {'SO': 'pine', 'ŚW': 'spruce', 'MD': 'larch', 'DG': 'spruce', 'JD': 'spruce', 'DB': 'oak', 'DB.S': 'oak', 'DB.B': 'oak', 'DB.C': 'oak', 'BK': 'beech', 'BRZ': 'birch', 'OL': 'alder',
         'OL.S': 'alder', 'LP': 'lime', 'JW': 'maple', 'KL': 'maple', 'JS': 'ash', 'WZ': 'ash', 'GB': 'hornbeam', 'TP': 'poplar', 'OS': 'poplar', 'WB': 'willow', 'AK': 'ash'}
LATIN = {'Tilia': 'lime', 'Quercus': 'oak', 'Fagus': 'beech', 'Fraxinus': 'ash', 'Carpinus': 'hornbeam', 'Populus': 'poplar', 'Betula': 'birch', 'Salix': 'willow', 'Pseudotsuga': 'spruce',
         'Larix': 'larch', 'Aesculus': 'chestnut', 'Acer': 'maple', 'Alnus': 'alder', 'Pinus': 'pine', 'Picea': 'spruce'}
# What is likely to grow where nobody has written it down: [species, share].
LIKELY = {
    'conifer': dict(pine=.8, spruce=.13, larch=.04, birch=.03), 'mixed': dict(pine=.3, spruce=.08, birch=.17, oak=.2, beech=.13, alder=.07, lime=.05),
    'leafy': dict(alder=.22, birch=.14, oak=.2, beech=.16, lime=.09, ash=.06, hornbeam=.08, maple=.05), 'wet': dict(alder=.5, willow=.36, poplar=.06, birch=.08),
    'road': dict(lime=.34, maple=.22, ash=.16, chestnut=.08, oak=.06, birch=.06, willow=.08), 'tall': dict(poplar=.6, lime=.15, ash=.15, oak=.1),
    'garden': dict(spruce=.24, birch=.16, lime=.12, maple=.14, apple=.12, thuja=.1, chestnut=.05, pine=.07), 'low': dict(apple=.5, thuja=.18, bush=.17, spruce=.1, birch=.05),
    'open': dict(oak=.28, lime=.18, willow=.2, birch=.12, maple=.1, apple=.12), 'orchard': dict(apple=1), 'thicket': dict(bush=.6, willow=.2, birch=.12, alder=.08)}
LEAST = 2.2


def chance(x, y, salt):
    """A number from 0 to 1 that belongs to the place."""
    q = np.sin(np.round(x * 4) * 12.9898 + np.round(y * 4) * 78.233 + salt * 37.719) * 43758.5453
    return q - np.floor(q)


def pick(shares, u):
    names = list(shares)
    return np.array([S[n] for n in names])[np.minimum(np.searchsorted(np.cumsum([shares[n] for n in names]), u * .9999), len(names) - 1)]


def spread(grid, shape):
    """A plane of the 2.5 m grid at 1 m."""
    j, i = (np.minimum(np.round((np.arange(n) + .5) / CELL).astype(int), top - 1) for n, top in zip(shape, grid.shape))
    return grid[np.ix_(j, i)]


def canopy(ground, surface, kind, houses):
    """Height above the ground at 1 m, without houses, masts, wires and wind turbines."""
    high = np.nan_to_num(surface - ground, nan=0)
    # Two sheets east of the commune have no surface model: woods of a likely height stand there.
    blind = np.isnan(surface)
    if blind.any():
        noise = ndimage.gaussian_filter(np.random.default_rng(1).normal(size=high.shape).astype(np.float32), 1.6)
        high = np.where(blind & spread(np.isin(kind, [K['leafy'], K['conifer'], K['mixed']]), high.shape), 18 + 30 * noise, high)
    c = Canvas(1)
    c.transform, shape = (0, 1, 0, 0, 0, 1), high.shape
    c.shape = shape
    away = [(g.Buffer(1.6), 1) for g in houses + [g for name in ('BUBD_A', 'BUZT_A', 'BUIT_A') for g, _ in geo.bdot(name)]]
    away += [(g.Buffer({'turbina wiatrowa': 14}.get(a['RODZAJ'], 5)), 1) for g, a in geo.bdot('BUWT_P')] + [(g.Buffer(4), 1) for g, _ in geo.bdot('BUZT_P')]
    # Nor does anything stand on a weir or on the beach, which was dug after the flight.
    away += [(waters.corridor(w, -4, 12, 1), 1) for w in waters.WEIRS]
    high[(c.burn(away) > 0) | spread(kind == K['sand'], shape)] = 0
    # Blades of the turbines hang in the air over open fields.
    round_ = c.burn([(g.Buffer(75), 1) for g, a in geo.bdot('BUWT_P') if a['RODZAJ'] == 'turbina wiatrowa']) > 0
    high[round_ & (high > 28)] = 0
    # A wire is one pixel wide: nothing beside it.
    wires = c.burn([(g.Buffer(2.5), 1) for g, _ in geo.bdot('SULN_L')]) > 0
    high = np.where(wires, np.minimum(high, ndimage.grey_opening(np.where(wires, high, high), 3)), high)
    return np.clip(high, 0, 46).astype(np.float32)


def tops(high, broad):
    """(rows, columns) of the tree tops: higher than everything within a radius that grows with the height."""
    soft = ndimage.gaussian_filter(high, .7)
    found = np.zeros(high.shape, bool)
    reach = np.clip(np.round(.7 + high * np.where(broad, .1, .062)), 1, 4).astype(np.uint8)
    reach[high < LEAST] = 0
    for r in range(1, 5):
        j, i = np.ogrid[-r:r + 1, -r:r + 1]
        peak = ndimage.maximum_filter(soft, footprint=j * j + i * i <= r * r + .5)
        found |= (reach == r) & (soft >= peak)
    return np.nonzero(found)


def trees(ground, surface, kind, wet, houses):
    """Columns x, y (metres), height, radius of the crown, species. wet: metres to the nearest water."""
    high = canopy(ground, surface, kind, houses)
    at = lambda grid, x, y: grid[np.clip(np.round(y / CELL).astype(int), 0, H - 1), np.clip(np.round(x / CELL).astype(int), 0, W - 1)]
    row, column = tops(high, ~spread(np.isin(kind, [K['conifer'], K['mixed']]), high.shape))
    x, y, h = column + .5, row + .5, high[row, column]
    # The crown: what is nearer to this top than to any other.
    mark = np.zeros(high.shape, bool)
    mark[row, column] = True
    away, (nj, ni) = ndimage.distance_transform_edt(~mark, return_indices=True)
    own = np.zeros(high.shape, np.int32)
    own[row, column] = np.arange(len(row))
    mine = own[nj, ni]
    part = (high > .45 * h[mine]) & (away < 9)
    r = np.clip(np.sqrt(np.bincount(mine[part], minlength=len(row)) / np.pi), .7, 9)
    del away, nj, ni, own, mine, part

    k = at(kind, x, y)
    u, v = chance(x, y, 1), chance(x, y, 2)
    species = np.full(len(x), S['oak'], np.uint8)

    def give(where, name):
        species[where] = pick(LIKELY[name], u[where])

    give(np.ones(len(x), bool), 'open')
    for name in ('conifer', 'mixed', 'leafy', 'thicket', 'orchard'):
        give(k == K[name], name)
    wooded = np.isin(k, [K['conifer'], K['mixed'], K['leafy']])
    homely = np.isin(k, [K[n] for n in ('garden', 'allotment', 'yard', 'lawn', 'pitch')])
    give(homely & (h >= 6.5), 'garden')
    give(homely & (h < 6.5), 'low')
    damp = (at(wet, x, y) < 9) | np.isin(k, [K['marsh'], K['reed']])
    give(damp & ~homely & (~wooded | (at(wet, x, y) < 4)), 'wet')
    # A row of trees was planted with one species.
    c = Canvas()
    lines = [g for g, a in geo.bdot('OIPR_L') if a['RODZAJ'] == 'rząd drzew']
    row_ = at(c.burn([(g.Buffer(7), n + 1) for n, g in enumerate(lines)], 5), x, y)
    in_row = (row_ > 0) & ~wooded
    tall = np.zeros(len(lines) + 1)
    np.maximum.at(tall, row_[in_row], h[in_row])
    count = np.maximum(np.bincount(row_[in_row], minlength=len(lines) + 1), 1)
    share_wet = np.bincount(row_[in_row], damp[in_row], len(lines) + 1) / count
    who = np.array([pick(LIKELY['wet' if share_wet[n] > .6 else 'tall' if tall[n] > 25 else 'road'], np.array([chance(np.float64(n), 7., 3)]))[0] for n in range(len(lines) + 1)], np.uint8)
    keep = in_row & (v < .93)
    species[keep] = who[row_[keep]]
    # The state forests know what they have planted, and when.
    stands = [(g, a) for f in ('forest_Gdańsk', 'forest_Olsztyn') for g, a in geo.features(f)]
    n = at(c.burn([(g, m + 1) for m, (g, a) in enumerate(stands)], 5), x, y)
    main = np.array([255] + [S.get(CODES.get(a['species_cd'] or ''), 255) for g, a in stands])
    part = np.array([0] + [int(a['part_cd']) / 10 if str(a['part_cd'] or '').isdigit() else .6 for g, a in stands])
    known = (n > 0) & (main[n] < 255) & (v < part[n] * .95 + .05)
    species[known] = main[n][known]
    # Stands cut and planted again since the flight: nothing is higher than its age allows.
    age = np.array([999] + [a['spec_age'] or 999 for g, a in stands])
    limit = 1.5 + .75 * age[n]
    late = (n > 0) & (h > limit)
    h = np.where(late, limit * (.8 + .4 * u), h)
    r = np.where(late, np.minimum(r, h * .3), r)
    # Monuments of nature by name.
    named = []
    for g, a in geo.bdot('OIPR_P'):
        what = next((v_ for k_, v_ in LATIN.items() if k_ in (a.get('INFORMACJADODATKOWA') or '')), None)
        if a.get('POMNIKPRZYRODY') == 'pomnik przyrody' and what:
            d = np.hypot(x - g.GetX(), y - g.GetY()) - h * .25
            m = int(d.argmin())
            if d[m] < 6:
                species[m] = S[what]
                named.append((x[m], y[m], what))
    h = np.where(species == S['bush'], np.minimum(h, 5.5), h)
    print(f'{len(x)} trees, {int(known.sum())} with species from the forest data, {len(named)} monuments, {int(late.sum())} in young stands')
    return high, (x, y, h, r, species)


def write(x, y, h, r, species):
    """Sorted by strips of 8 m: x and y in thirds of a metre, height in steps of 20 cm, crown in steps of 10 cm."""
    X, Y = np.round(x * 3).astype(np.int64), np.round(y * 3).astype(np.int64)
    order = np.lexsort((X, Y // 24))
    X, Y = X[order], Y[order]
    strips = int(Y.max() // 24) + 1
    count = np.bincount(Y // 24, minlength=strips)
    # Steps to the east; a strip begins again from zero.
    step = np.diff(X, prepend=0)
    first = np.concatenate([[0], np.cumsum(count)[:-1]])[count > 0]
    step[first] = X[first]
    byte = lambda a, low=0: np.clip(np.round(a), low, 255).astype(np.uint8).tobytes()
    data = b''.join([np.uint32(len(X)).tobytes(), byte(step & 255), byte(step >> 8), byte(Y % 24), np.uint32(strips).tobytes(), count.astype(np.uint32).tobytes(),
                     byte(h[order] * 5, 1), byte(r[order] * 10, 5), byte(species[order])])
    path = os.path.join(OUT, 'trees.gz')
    with open(path, 'wb') as f:
        f.write(gzip.compress(data, 9, mtime=0))
    print('trees.gz', os.path.getsize(path))
