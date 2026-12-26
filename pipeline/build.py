#!/usr/bin/env python3
"""Turn the raw downloads into the files the web app loads (public/data)."""
import gzip, json, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy import ndimage
from config import OUT, CELL, CHUNK, COARSE, NX, NY, W, H, X0, Y0, LIFT
import buildings, cloud, geo, horizon, land, marks, places, rasters, streets, trees, waters, ways


def dump(name, data):
    path = os.path.join(OUT, name)
    with open(path, 'w') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(name, len(data) if isinstance(data, list) else '', os.path.getsize(path), flush=True)


def filled(a):
    hole = ~np.isfinite(a)
    return a[tuple(ndimage.distance_transform_edt(hole, return_distances=False, return_indices=True))] if hole.any() else a


def nodes(ground):
    """The 1 m model on the nodes of the grid: the mean of 2 x 2 or 3 x 3 pixels around each of them.

    Fields are smoother than the laser can measure: where a wider mean differs by less than 5 cm it is the better one."""
    soft = ndimage.uniform_filter(ground, 3)
    wide = ndimage.gaussian_filter(ground, 2.5)
    t = np.clip((abs(soft - wide) - .03) / .05, 0, 1)
    fine = wide * (1 - t) + soft * t
    # Node k lies at 2.5 k m, pixel m covers m to m + 1.
    y, x = np.arange(H) * CELL - .5, np.arange(W) * CELL - .5
    out = np.empty((H, W), np.float32)
    for j in range(0, H, 512):
        yy, xx = np.meshgrid(y[j:j + 512], x, indexing='ij')
        out[j:j + 512] = ndimage.map_coordinates(fine, [yy, xx], order=1, mode='nearest')
    return out


def sampler(a, cell=1., shift=.5):
    """a(x, y) in metres from the grid origin, bilinear."""
    def at(x, y):
        z = ndimage.map_coordinates(a, [np.atleast_1d(y) / cell - shift, np.atleast_1d(x) / cell - shift], order=1, mode='nearest')
        return z if np.ndim(x) else float(z[0])
    return at


def pack_height(a):
    """Steps of 2 cm; each value minus its west, south and south-west neighbours' plane, zigzag coded, low bytes first, then high bytes."""
    q = np.round(a * 50).astype(np.int32)
    q[:, 1:] = np.diff(q, axis=1)
    q[1:] = np.diff(q, axis=0)
    z = ((q << 1) ^ (q >> 31)).astype(np.uint16)
    return gzip.compress((z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes(), 9, mtime=0)


def tile(job):
    name, h, k, m = job
    for end, data in (('h', pack_height(h)), ('c', gzip.compress(k.tobytes() + m.tobytes(), 9, mtime=0))):
        with open(os.path.join(OUT, f'{name}.{end}.gz'), 'wb') as f:
            f.write(data)


def shade(high, over, houses):
    """Heights of trees and houses above the ground, one value for 5 x 5 m in steps of 20 cm: they throw the shadows."""
    c = land.Canvas(1)
    c.shape, c.transform = high.shape, (0, 1, 0, 0, 0, 1)
    house = c.burn([(g, 1) for g in houses]) > 0
    a = ndimage.uniform_filter(np.where(house, np.nan_to_num(over), high), 3)
    rows, columns = a.shape[0] // 5, a.shape[1] // 5
    a = a[:rows * 5, :columns * 5].reshape(rows, 5, columns, 5).max((1, 3))
    data = gzip.compress(np.clip(np.round(a * 5), 0, 255).astype(np.uint8).tobytes(), 9, mtime=0)
    with open(os.path.join(OUT, 'tops.gz'), 'wb') as f:
        f.write(data)
    print('tops.gz', len(data), flush=True)


def write_tiles(height, kind, more):
    """Each tile carries one extra sample on every side, so slopes match across tile edges."""
    os.makedirs(os.path.join(OUT, 'tiles'), exist_ok=True)
    h, k, m = (np.pad(a, ((1, 2), (1, 2)), mode='edge') for a in (height, kind, more))
    jobs = [(f'tiles/{i}_{j}', h[s], k[s], m[s]) for j in range(NY) for i in range(NX)
            for s in [np.s_[j * CHUNK:(j + 1) * CHUNK + 3, i * CHUNK:(i + 1) * CHUNK + 3]]]
    far = np.s_[1:-1:COARSE, 1:-1:COARSE]
    # From afar a cell shows the ground around it, not a ditch it happens to hit.
    calm = np.pad(ndimage.median_filter(height, 3), ((1, 2), (1, 2)), mode='edge')
    calm = np.where(k >= land.WATER, h, calm)
    jobs.append(('base', calm[far], k[far], m[far]))
    with ProcessPoolExecutor(16) as pool:
        list(pool.map(tile, jobs, chunksize=8))


def main():
    os.makedirs(OUT, exist_ok=True)
    ground, surface = filled(rasters.read('nmt')), rasters.read('nmpt')
    print('ground', ground.shape, float(ground.min()), float(ground.max()), flush=True)
    height = nodes(ground)
    houses = buildings.plans(buildings.buildings())
    kind, more, crops = land.cover(houses)
    bare = height.copy()
    height, kind = waters.lakes(height, kind)
    lines, height, away = waters.streams(ground, height, kind)
    print('streams', len(lines), flush=True)
    wet = np.minimum(away, ndimage.distance_transform_edt(kind < land.WATER) * CELL)
    # high: the trees above each square metre, for the floor of the woods, for shadows and for the sounds.
    high, (x, y, h, r, species) = trees.trees(ground, surface, kind, wet, houses)
    np.save(os.path.join(rasters.SHAPES, 'ground.npy'), kind)
    flat = streets.fitted(ways.lines(), [geo.points(g) for g, _ in geo.bdot('BUIN_L')], houses)
    x, y, stay = streets.clear(flat, x, y, h, r)
    x, y, h, r, species = (a[stay] for a in (x, y, h, r, species))
    squares, stay = streets.areas(flat, houses, x, y, h)
    at = sampler(height, CELL, 0)
    spans = ways.bridges(sampler(bare, CELL, 0), at, cloud.seen())
    stay &= ways.beside(spans, x, y, at(x, y) + h)
    trees.write(*(a[stay] for a in (x, y, h, r, species)))
    crown = ndimage.uniform_filter(ndimage.maximum_filter(high, 3), 3)
    j, i = (np.minimum((np.arange(n) * CELL).astype(int), top - 1) for n, top in ((H, high.shape[0]), (W, high.shape[1])))
    crown = crown[np.ix_(j, i)]
    # Under the trees at the edge of a field nothing is sown.
    kind[np.isin(kind, land.FIELDS) & (crown > 3)] = land.K['rough']
    keep = np.isin(kind, land.FIELDS) | (kind >= land.WATER)
    more = np.where(keep, more, np.where(kind == land.K['built'], 0, np.clip(np.round(crown), 0, 60))).astype(np.uint8)
    shade(high, surface - ground, houses)
    write_tiles(height, kind, more)
    dump('streams.json', lines)
    roads = ways.roads(flat, squares)
    roads['bridges'] = spans
    dump('roads.json', roads)
    dump('places.json', places.places(lambda x, y: at(x, y) - LIFT))
    dump('rivers.json', places.rivers())
    dump('streets.json', places.streets(ways.coded, ways.simplify))
    top = sampler(np.where(np.isfinite(surface), surface, ground))
    dump('marks.json', marks.marks(at, top, [f[3] for f in flat]))
    dump('wires.json', marks.wires(top, sampler(ground)))
    dump('meta.json', {'cell': CELL, 'chunk': CHUNK, 'nx': NX, 'ny': NY, 'coarse': COARSE, 'x0': X0, 'y0': Y0, 'lift': LIFT, 'kinds': land.KINDS, 'species': trees.SPECIES,
                       'border': places.border(ways.coded, ways.simplify),
                       'min': float(height.min()), 'max': float(height.max()), 'horizon': horizon.horizon(bare)})


if __name__ == '__main__':
    main()
