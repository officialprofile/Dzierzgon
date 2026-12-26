"""Lakes, ponds and wide rivers as water with a level and a bed; rivers, streams and ditches as lines in beds of their own."""
import numpy as np
from numba import njit
from osgeo import gdal, ogr
from scipy import ndimage
from config import CELL, W, H, LIFT
from land import WATER
from ways import coded, inside
import geo

DEPTH = .12 * np.arange(32) ** 1.35                      # metres for each depth code (src/ground.js has the same line)
FINE = .5
# The two weirs of the Dzierzgoń with a real fall, read off the scan, in metres from the grid origin. crest: from the left bank to the right;
# fall: the water on its way down as (metres past the crest, height); walls: the tops of those on both sides in the same way;
# white: metres of foam below the fall.
WEIRS = [
    {'crest': [(10309.1, 8475.4), (10309.1, 8466.9)], 'fall': [(0, 22.3), (.6, 22.05), (1.1, 21.65), (1.6, 21.2), (2.1, 20.8), (2.6, 20.4), (2.9, 20.15)],
     'walls': [(-2.7, 24.4), (-1.2, 24.0), (0, 23.7), (1, 23.1), (2, 22.4), (3, 21.75), (4, 21.45), (10, 21.45)], 'white': 6},
    {'crest': [(11048.6, 8575.1), (11044.4, 8569.3)], 'fall': [(0, 17.45), (.2, 17.1), (.4, 16.8), (2.3, 16.75), (2.6, 16.5), (3, 16.25)], 'walls': [], 'white': 10}]
LOW = 8.0 + LIFT                                                # ditches hold water all year only in the fens of the Vistula delta


def past(weir, d, s):
    """The point d metres below the crest of a weir and s metres from its left end."""
    (ax, ay), (bx, by) = weir['crest']
    l = np.hypot(bx - ax, by - ay)
    u, v = (bx - ax) / l, (by - ay) / l
    return ax + u * s - v * d, ay + v * s + u * d


def corridor(weir, d0, d1, side):
    """The river at a weir from d0 to d1 metres past the crest and `side` metres beyond the banks."""
    w = np.hypot(*np.subtract(*weir['crest']))
    ring = [past(weir, d, s) for d, s in ((d0, -side), (d1, -side), (d1, w + side), (d0, w + side), (d0, -side))]
    return ogr.CreateGeometryFromWkt('POLYGON((' + ','.join(f'{x} {y}' for x, y in ring) + '))')


def surfaces():
    """All lakes and wide rivers; a river is cut at the crest of a weir, for each part has a level of its own."""
    cuts = [corridor(w, -.01, .01, 4) for w in WEIRS]
    for g, a in geo.bdot('PTWP_A'):
        grid = g.GetSpatialReference()
        for c in cuts:
            if g.Intersects(c):
                g = g.Difference(c)
        for p in geo.polygons(g):
            p.AssignSpatialReference(grid)
            yield p, a['RODZAJ'] == 'woda płynąca'


def lakes(height, kind):
    """The height becomes the water level and the kind a depth code.

    The bed deepens with the distance from the shore, measured on a 0.5 m raster, so that the bed and the bank cross
    the water level on the mapped shoreline."""
    near, level, still = np.full((H, W), -99, np.float32), np.zeros((H, W), np.float32), np.zeros((H, W), bool)
    k = round(CELL / FINE)
    for g, flows in surfaces():
        x0, x1, y0, y1 = g.GetEnvelope()
        i0, j0, i1, j1 = max(0, int(x0 // CELL) - 4), max(0, int(y0 // CELL) - 4), min(W, int(x1 // CELL) + 6), min(H, int(y1 // CELL) + 6)
        if i1 - i0 < 2 or j1 - j0 < 2:
            continue
        shape = ((j1 - j0) * k, (i1 - i0) * k)
        mem = gdal.GetDriverByName('MEM').Create('', shape[1], shape[0], 1, gdal.GDT_Byte)
        mem.SetGeoTransform((i0 * CELL - FINE / 2, FINE, 0, j0 * CELL - FINE / 2, 0, FINE))
        source = ogr.GetDriverByName('Memory').CreateDataSource('v')
        mem.SetProjection(g.GetSpatialReference().ExportToWkt())
        layer = source.CreateLayer('p', g.GetSpatialReference(), ogr.wkbUnknown)
        f = ogr.Feature(layer.GetLayerDefn())
        f.SetGeometry(g)
        layer.CreateFeature(f)
        gdal.RasterizeLayer(mem, [1], layer, burn_values=[1])
        wet = mem.ReadAsArray() > 0
        d = ((ndimage.distance_transform_edt(wet) if wet.any() else 0) - ndimage.distance_transform_edt(~wet))[::k, ::k] * FINE
        at = np.s_[j0:j1, i0:i1]
        h, inner = height[at], d > 0
        if not inner.any():
            continue
        # The laser sees the surface: ponds are level.
        mid = np.percentile(h[inner], 30)
        if flows:
            across = 2 * int(np.ceil(d.max() / CELL)) + 3
            low = ndimage.minimum_filter(np.where(inner, h, np.inf), across)
            weight = ndimage.gaussian_filter(inner.astype(np.float32), 4)
            mid = (ndimage.gaussian_filter(np.where(inner, low, 0), 4) / np.maximum(weight, 1e-6))[tuple(ndimage.distance_transform_edt(~inner, return_distances=False, return_indices=True))]
        wins = d > near[at]
        near[at] = np.where(wins, d, near[at])
        level[at] = np.where(wins, mid, level[at])
        still[at] = np.where(wins, not flows, still[at])
    wet = near > 0
    height[wet] = level[wet]
    bank = (near <= 0) & (near > -4)
    height[bank] = np.clip(height, level - .12 * near, level - .7 * near + .1)[bank]
    rim = (near <= -4) & (near > -7)
    height[rim] = np.maximum(height, level + .25)[rim]
    depth = np.where(still, np.minimum(.22 * near, 6), np.minimum(.25 * near, 1.4))
    code = np.clip(np.round((np.maximum(depth, 0) / .12) ** (1 / 1.35)), 1, 31).astype(np.uint8)
    kind[wet] = WATER | code[wet]
    return height, kind


def falling(h):
    """The best line that never rises (pool adjacent violators)."""
    value, count = [], []
    for v in h:
        value.append(v)
        count.append(1)
        while len(value) > 1 and value[-2] < value[-1]:
            v2, c2 = value.pop(), count.pop()
            value[-1] = (value[-1] * count[-1] + v2 * c2) / (count[-1] + c2)
            count[-1] += c2
    return np.repeat(value, count)


@njit(cache=True)
def stamp(x, y, level, half, away, water, wide, reach):
    """Distance from the middle of the nearest stream, its level and half its width, for the nodes close to it."""
    for k in range(len(x)):
        r = half[k] + reach
        for j in range(max(0, int((y[k] - r) / CELL)), min(H - 1, int((y[k] + r) / CELL) + 1) + 1):
            for i in range(max(0, int((x[k] - r) / CELL)), min(W - 1, int((x[k] + r) / CELL) + 1) + 1):
                d = ((i * CELL - x[k]) ** 2 + (j * CELL - y[k]) ** 2) ** .5 - half[k]
                if d < away[j, i]:
                    away[j, i], water[j, i], wide[j, i] = d, level[k], half[k]


def streams(ground, height, kind):
    """[{w: widths at both ends in dm, p: steps}] and the terrain with their beds.

    ground: the 1 m model. The lowest ground close to the line is the water; it only ever falls downstream, and
    between the mouths of a culvert the road above it is left alone."""
    lowest = ndimage.minimum_filter(ground, 5)
    out, cuts = [], []
    lines = [(pts, a, c) for c in ('SWRS_L', 'SWKN_L', 'SWRM_L') for g, a in geo.bdot(c) for pts in geo.lines(g) if inside(pts)]
    for pts, a, c in lines:
        p = np.array(pts)
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        n = max(3, int(s[-1] / 2) + 1)
        t = np.linspace(0, s[-1], n)
        x, y = np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])
        keep = (x > 0) & (y > 0) & (x < (W - 1) * CELL) & (y < (H - 1) * CELL)
        if keep.sum() < 3:
            continue
        x, y = x[keep], y[keep]
        h = lowest[y.astype(int), x.astype(int)]
        if c == 'SWRM_L' and np.median(h) > LOW:
            continue
        if h[-4:].mean() > h[:4].mean() + .3:
            x, y, h = x[::-1], y[::-1], h[::-1]
        piped = h - ndimage.median_filter(h, 41, mode='nearest') > .45
        if piped.all():
            continue
        q = np.arange(len(h))
        level = falling(np.interp(q, q[~piped], h[~piped]))
        half = float(a['SZEROKOSC'] or 1) / 2
        cover = kind[np.round(y / CELL).astype(int), np.round(x / CELL).astype(int)]
        gone = piped | (cover >= WATER)                 # lakes and wide rivers have a surface of their own
        start = 0
        for m in range(1, len(x) + 1):
            if m == len(x) or gone[m] != gone[start]:
                a0, a1 = max(0, start - (start > 0 and not piped[start - 1])), min(len(x), m + (m < len(x) and not piped[m]))
                if not gone[start] and a1 - a0 > 2:
                    cuts.append((x[a0:a1], y[a0:a1], level[a0:a1], half))
                start = m
    away = np.full((H, W), 99, np.float32)
    water, wide = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
    for x, y, level, half in cuts:
        stamp(x, y, level, np.full(len(x), half), away, water, wide, 5.0)
        # A point every 12 m at least, more where the line bends.
        pts = list(zip(x.tolist(), y.tolist()))
        from ways import simplify
        kept = {p: None for p in simplify(pts, .3)}
        order = [i for i, p in enumerate(pts) if p in kept or i % 6 == 0 or i == len(pts) - 1]
        out.append({'w': [round(half * 20)] * 2, 'p': coded([pts[i] for i in order])})
    dry = kind < WATER
    bed = dry & (away < 1.3)                             # at least one node wide
    height[bed] = np.minimum(height, water - .12 - .22 * np.minimum(wide, 2.5))[bed]
    bank = dry & (away >= 1.3) & (away < 3.2)
    height[bank] = np.minimum(height, water + .12 + .45 * (away - 1.3) + 9 * (away > 2.6))[bank]
    return out, height, away
