"""Streets as they are: edges of the roads, pavements, car parks and yards, from how brightly the ground reflects the laser
(asphalt is dark, paving is grey, grass is bright) and from the photo in the near infrared (what is green is not a street)."""
import math, os
from concurrent.futures import ProcessPoolExecutor
import contourpy
import numpy as np
from osgeo import gdal, ogr
from scipy import ndimage
from scipy.spatial import cKDTree
from config import CELL, W, H
from land import BEACH, Canvas, FIELDS, K, WATER
from ways import ASPHALT, PAVED, SLABS, GRAVEL, DIRT, SURFACE, inside, simplify
import geo, rasters

PX = .5                                                  # metres
TILE, EDGE = 320, 24
DARK, BRIGHT = 166, 191                                  # brightness: asphalt away from any road below, grass above
STEP, SIDE = 2., .25


def layers(x0, y0, x1, y1):
    """(brightness, greenness, light and colour of the photo, share of crowns and roofs around, greenness everywhere) at half a metre; NaN where they are not known."""
    bright = rasters.read('bright', x0, y0, x1, y1).astype(np.float32)
    there = ndimage.gaussian_filter((bright > 0).astype(np.float32), .7)
    bright = np.where(there > .12, ndimage.gaussian_filter(bright, .7) / np.maximum(there, 1e-6), np.nan)
    pooled = lambda a: a.reshape(a.shape[0], a.shape[1] // 2, 2, a.shape[2] // 2, 2).mean((2, 4), dtype=np.float32)
    infra, photo = pooled(rasters.read('infra', x0, y0, x1, y1)), pooled(rasters.read('fine', x0, y0, x1, y1))
    green = np.where(infra.max(0) > 0, (infra[0] - infra[1]) / (infra[0] + infra[1] + 1), np.nan)
    # Under a crown the photo shows the tree, not the ground. In deep shade nothing looks green, and what is tall leans over its surroundings.
    high = rasters.read('nmpt', x0, y0, x1, y1) - rasters.read('nmt', x0, y0, x1, y1)
    raw = green.copy()
    crown, wall = (np.kron(m, np.ones((2, 2), bool)) for m in (high > 1.8, ndimage.maximum_filter(high, 5) > 3))
    green[crown & (green > .1) | wall | (photo.sum(0) < 250)] = np.nan
    return bright, green, photo, np.kron(ndimage.uniform_filter((high > 1.8).astype(np.float32), 11), np.ones((2, 2), np.float32)), raw


def soft(bright, green):
    """0 on hard ground, 1 on grass and soil that grows something; NaN where nothing is known. The laser counts for more than the photo,
    but what is green now is no street: a garden that was bare during the flight is as dark as paving."""
    a, b = np.clip((bright - BRIGHT + 5) / 10, 0, 1), np.clip((green - .02) / .14, 0, 1)
    both = .6 * a + .4 * b
    return np.where(green > .2, 1, np.where(np.isnan(both), np.where(np.isnan(a), b, a), both))


def resampled(pts, step=STEP):
    """Points every two metres or so, their direction."""
    p = np.array(pts)
    run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    s = np.linspace(0, run[-1], max(2, round(run[-1] / step) + 1))
    q = np.stack([np.interp(s, run, p[:, 0]), np.interp(s, run, p[:, 1])], 1)
    wide = np.stack([ndimage.gaussian_filter1d(q[:, k], 1.5, mode='nearest') for k in (0, 1)], 1)
    t = np.gradient(wide, axis=0)
    return q, t / np.maximum(np.hypot(*t.T), 1e-9)[:, None]


def edge(change, half, options):
    """The best distance of the edge at every station: a clear change of the ground, near the width in the database, without jumps."""
    prior = .1 * np.square(options - half)
    gain = change - prior
    best, back = gain[0], []
    jump = .22 * abs(options[:, None] - options[None]) / SIDE
    for g in gain[1:]:
        way = best[:, None] - jump
        back.append(way.argmax(0))
        best = way.max(0) + g
    at = [int(best.argmax())]
    for b in back[::-1]:
        at.append(int(b[at[-1]]))
    at = np.array(at[::-1])
    return options[at], change[np.arange(len(at)), at].mean()


def fit(way):
    """Move one road onto its picture: (kind, main road, points, shift to the left, width) at every station."""
    kind, wide, main, pts = way
    q, t = resampled(pts)
    n, half = np.stack([-t[:, 1], t[:, 0]], 1), wide / 2
    options = np.arange(max(.5, half * .55), half + (2.6 if half > 1.2 else 1.1), SIDE)
    far = options[-1] + 1.5
    side = np.arange(-far, far + .01, SIDE)
    known = np.zeros(len(q))
    if kind == DIRT:
        return kind, main, q, n, known, np.full(len(q), wide)
    values = np.full((2, len(q), len(side)), np.nan, np.float32)
    for a in range(0, len(q), 100):
        x, y = q[a:a + 100, 0, None] + n[a:a + 100, 0, None] * side, q[a:a + 100, 1, None] + n[a:a + 100, 1, None] * side
        x0, y0, x1, y1 = int(x.min()) - 3, int(y.min()) - 3, int(x.max()) + 4, int(y.max()) + 4
        if x0 < 0 or y0 < 0 or x1 > W * CELL or y1 > H * CELL:
            continue
        for k, layer in enumerate(layers(x0, y0, x1, y1)[:2]):
            values[k, a:a + 100] = ndimage.map_coordinates(layer, [(y - y0) / PX - .5, (x - x0) / PX - .5], order=1, mode='nearest')
    if np.isfinite(values).mean() < .3:
        return kind, main, q, n, known, np.full(len(q), wide)
    out = []
    for sign in (1, -1):
        change = np.zeros((len(q), len(options)))
        for k, (unit, share) in enumerate(((14, .65), (.2, .35))):
            for m, e in enumerate(options):
                inner, outer = (side * sign > e - min(1.2, e)) & (side * sign < e - .1), (side * sign > e + .1) & (side * sign < e + 1.3)
                v = [np.where(np.isfinite(values[k][:, b]).sum(1) > 1, np.nansum(values[k][:, b], 1) / np.maximum(np.isfinite(values[k][:, b]).sum(1), 1), np.nan) for b in (inner, outer)]
                change[:, m] += share * np.clip(np.nan_to_num((v[1] - v[0]) / unit), -.3, 1)
        change = ndimage.gaussian_filter1d(change, 1.5, axis=0, mode='nearest')
        # Where roads meet there is no edge.
        end = min(4, len(q) // 3)
        change[:end] = change[len(q) - end:] = 0
        e, sure = edge(change, half, options)
        out.append(e if sure > .1 else np.full(len(q), half))
    shift, width = (out[0] - out[1]) / 2, out[0] + out[1]
    return kind, main, q, n, ndimage.gaussian_filter1d(shift, 4, mode='nearest'), ndimage.median_filter(width, min(15, len(q)), mode='nearest')


def beside(p, wide, walls, owner, houses):
    """How far the points of a road have to move to keep its edge off the walls, two metres at most."""
    total = np.zeros_like(p)
    for _ in range(6):
        d, k = walls.query(p + total)
        need = wide / 2 + .15 - d
        push = np.zeros_like(p)
        for i in np.nonzero(need > 0)[0]:
            x, y = p[i] + total[i]
            if not houses[owner[k[i]]].Contains(ogr.CreateGeometryFromWkt(f'POINT({x} {y})')):      # a road through a gate stays
                push[i] = ((x, y) - walls.data[k[i]]) / max(d[i], .01) * need[i]
        if not push.any():
            break
        total += 1.4 * ndimage.gaussian_filter1d(push, 1.5, axis=0, mode='nearest')
    return total * np.minimum(1, 2 / np.maximum(np.hypot(*total.T), 1e-6))[:, None]


def fitted(flat, bridges, houses):
    """All roads moved: [(kind, width, main road, points)]. Those that meet still do."""
    with ProcessPoolExecutor(24) as pool:
        found = list(pool.map(fit, flat, chunksize=8))
    key = lambda p: (round(p[0], 1), round(p[1], 1))
    # Every crossing goes where most of its roads want it.
    nodes = {}
    for k, (kind, main, q, n, shift, width) in enumerate(found):
        for at, near in ((0, min(5, len(q) - 1)), (-1, -min(6, len(q)))):
            if kind != DIRT:
                nodes.setdefault(key(q[at]), []).append((n[near], shift[near], width[near]))
    moved = {}
    for p, ways in nodes.items():
        a = sum((w * np.outer(n, n) for n, s, w in ways), .15 * np.eye(2) * sum(w for *_, w in ways))
        moved[p] = np.linalg.solve(a, sum(w * n * s for n, s, w in ways))
    decks = [np.array(b) for b in bridges]
    outlines = [resampled(geo.points(g), .4)[0] for g in houses]
    walls, owner = cKDTree(np.concatenate(outlines)), np.repeat(np.arange(len(houses)), [len(o) for o in outlines])
    out = []
    for kind, main, q, n, shift, width in found:
        v = n * shift[:, None]
        run = np.arange(len(q)) * STEP
        for end, d in ((0, run), (-1, run[-1] - run)):
            t = np.clip(d / 12, 0, 1)[:, None]
            t = t * t * (3 - 2 * t)
            v = v * t + moved.get(key(q[end]), np.zeros(2)) * (1 - t)
        # Bridges stay where they are, and the road on them.
        free = np.ones((len(q), 1))
        for b in decks:
            if (abs(q - b.mean(0)).min(0) < 60).all():
                d = np.min([np.hypot(*(q - (b[0] + (b[-1] - b[0]) * s)).T) for s in np.linspace(0, 1, 9)], 0)
                free *= np.clip((d - 6) / 12, 0, 1)[:, None]
        p = q + v * free
        start, pieces = 0, []
        while start < len(p) - 1:
            # One width as long as it differs by less than 60 cm, for 30 m at least.
            end = start + 1
            while end < len(p) - 1 and (end - start < 15 or len(p) - end < 15 or abs(width[end] - np.median(width[start:end])) < .6):
                end += 1
            pieces.append((start, end, round(float(np.median(width[start:end + 1])), 1)))
            start = end
        p = p + beside(p, np.array([pieces[0][2]] + [w for a, b, w in pieces for _ in range(a, b)]), walls, owner, houses) * free
        out += [(kind, w, main, simplify([tuple(c) for c in p[a:b + 1]], .15)) for a, b, w in pieces]
    return out


def clear(roads, x, y, h, r):
    """Trunks do not stand on a road: the crown above it belongs to a tree at its edge. New x, y, and which trees stay."""
    a, b, half = [], [], []
    for kind, wide, _, pts in roads:
        for p, q in zip(pts, pts[1:]):
            parts = max(1, math.ceil(math.dist(p, q) / 20))
            for k in range(parts):
                a.append([p[i] + (q[i] - p[i]) * k / parts for i in (0, 1)])
                b.append([p[i] + (q[i] - p[i]) * (k + 1) / parts for i in (0, 1)])
                half.append(wide / 2)
    a, b, half = np.array(a), np.array(b), np.array(half)
    tree = cKDTree((a + b) / 2)
    at, stay, moved = np.stack([x, y], 1).astype(float), np.ones(len(x), bool), 0
    margin = np.where(h < 5, np.clip(r * .9, .4, 2.5), np.clip(h * .03, .4, .8))        # a low crown is as wide as the bush
    near = tree.query_ball_point(at, 10 + half.max() + 1, workers=16)
    for k, list_ in enumerate(near):
        if not list_:
            continue
        s = np.array(list_)
        for tries in range(5):
            d = b[s] - a[s]
            t = np.clip(((at[k] - a[s]) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
            away = at[k] - a[s] - d * t[:, None]
            gap = np.hypot(*away.T) - half[s] - margin[k]
            m = int(gap.argmin())
            if gap[m] > -.01:
                break
            if tries == 4:
                stay[k] = False
                break
            l = math.hypot(*away[m])
            out = away[m] / l if l > .01 else np.array([-d[m][1], d[m][0]]) / (math.hypot(*d[m]) + 1e-9)
            at[k] += out * (.02 - gap[m])
            moved += tries == 0
    stay &= ((at > 0) & (at < (W * CELL, H * CELL))).all(1)
    print(f'{moved} trunks moved off the roads, {int((~stay).sum())} left out')
    return at[:, 0], at[:, 1], stay


def grown(mask, by):
    """The mask with an edge that lies so many metres further out, or further in."""
    if not mask.any() or mask.all():
        return mask
    return ndimage.distance_transform_edt(~mask) * PX <= by if by > 0 else ndimage.distance_transform_edt(mask) * PX > -by


def large(mask, least):
    """Its pieces of so many square metres or more."""
    mark, count = ndimage.label(mask, np.ones((3, 3)))
    keep = np.bincount(mark.ravel(), minlength=count + 1) * PX * PX >= least
    keep[0] = False
    return keep[mark]


def plain(rings):
    """An outline and its holes [(points, size)] with fewer points, but none that cross."""
    for part in (1, .5, .25, 0):
        out = [q for q in (simplify(r, part * (.5 if s > 40 else .2)) for r, s in rings) if len(q) > 3]
        q = [[(round(x, 1), round(y, 1)) for x, y in r] for r in out]
        if ogr.CreateGeometryFromWkt('POLYGON(' + ','.join('(' + ','.join(f'{x} {y}' for x, y in r + r[:1]) + ')' for r in q) + ')').IsValid():
            break
    return out


def tile(job):
    """Hard ground beside the roads in one square: {kind: [[outer ring, holes...]]}, and the trees that cannot stand on it."""
    x0, y0, roads, houses, pits, squares, barred = job
    gdal.PushErrorHandler('CPLQuietErrorHandler')
    a0, b0, a1, b1 = max(0, x0 - EDGE), max(0, y0 - EDGE), min(int(W * CELL), x0 + TILE + EDGE), min(int(H * CELL), y0 + TILE + EDGE)
    shape = round((b1 - b0) / PX), round((a1 - a0) / PX)
    c = Canvas(PX)
    c.shape, c.transform = shape, (a0, PX, 0, b0, 0, PX)
    line = lambda pts: ogr.CreateGeometryFromWkt('LINESTRING(' + ','.join(f'{x} {y}' for x, y in pts) + ')')
    shapes = [(line(p), w / 2, k) for k, w, _, p in roads]
    houses = [ogr.CreateGeometryFromWkb(g) for g in houses]
    bright, green, photo, crowns, raw = layers(a0, b0, a1, b1)
    if np.isfinite(bright).mean() < .3 or not photo.any():
        return None
    # Fallen leaves in a wood are as dark as paving.
    s = soft(bright + 14 * np.isnan(green) * np.clip(crowns * 2 - .6, 0, 1), green)
    # What nobody has seen is like the ground around it.
    known = np.isfinite(s)
    s = ndimage.gaussian_filter(np.where(known, s, 0), 1) / np.maximum(ndimage.gaussian_filter(known.astype(np.float32), 1), 1e-3)
    wider = ndimage.gaussian_filter(np.where(known, s, 0), 4) / np.maximum(ndimage.gaussian_filter(known.astype(np.float32), 4), 1e-3)
    s = np.where(ndimage.gaussian_filter(known.astype(np.float32), 1) > .15, s, wider)
    built = c.burn([(g, 1) for g in houses]) > 0
    ways = [(g, r, k) for g, r, k in shapes if k != DIRT]
    near = village = ndimage.distance_transform_edt(~built) * PX < 25
    near = near | c.burn([(g.Buffer(r + 7), 1) for g, r, k in ways if k in (ASPHALT, PAVED) and r > 1.2]) > 0
    cover = np.load(os.path.join(rasters.SHAPES, 'ground.npy'), mmap_mode='r')
    j, i = (np.clip(np.round((np.arange(n) * PX + PX / 2 + o) / CELL).astype(int), 0, top - 1) for n, o, top in ((shape[0], b0, H), (shape[1], a0, W)))
    ground = cover[np.ix_(j, i)]
    wild = np.isin(ground, [*FIELDS, *(K[n] for n in ('leafy', 'conifer', 'mixed', 'marsh', 'reed', 'pit', 'thicket', 'orchard', 'pitch'))]) | (ground >= WATER)
    wild &= c.burn([(g.Buffer(r + 4), 1) for g, r, k in ways if r > 1.2]) == 0
    near |= c.burn([(ogr.CreateGeometryFromWkb(g), 1) for g, _ in squares]) > 0
    wild |= c.burn([(ogr.CreateGeometryFromWkb(g), 1) for g in barred]) > 0
    hard = (s < .5) & near & ~wild & ~built
    outer = c.burn([(g.Buffer(r + .4), 1) for g, r, k in shapes]) > 0
    inner = c.burn([(g.Buffer(max(r - .4, .2)), 1) for g, r, k in shapes]) > 0
    # Under crowns and in the shade there are leaves and bare soil too: only the four metres next to a wall, a street or paving that the photo shows count.
    hard &= ndimage.binary_dilation(hard & (green < .12) | outer & village | built, np.ones((3, 3)), 8, mask=hard | outer | built)
    core = ndimage.binary_opening(hard & ~outer, np.ones((3, 3)))
    mark, count = ndimage.label(core, np.ones((3, 3)))
    big = np.bincount(mark.ravel(), minlength=count + 1) * PX * PX > 9
    big[0] = False
    core = big[mark]
    full = ndimage.binary_dilation(core, np.ones((3, 3)), 2, mask=hard & ~inner)
    # Paving reaches the walls; small gaps are cars and lamps, not flower beds.
    solid = full | inner | built
    full |= ndimage.binary_closing(solid, np.ones((3, 3)), 2) & ~solid & ndimage.binary_dilation(built, np.ones((3, 3)), 3) & ndimage.binary_dilation(full, np.ones((3, 3)), 2)
    mark, count = ndimage.label(~(full | inner | built))
    small = np.bincount(mark.ravel(), minlength=count + 1) * PX * PX < 5
    small[0] = False
    full |= small[mark] & ~inner
    # Cars, lamps and shadows leave ragged edges, the real ones are even.
    solid = grown(grown(grown(full | inner | built, .6), -1.3), .7)
    full = solid & ~inner & ~built & ~wild
    full = large(full, 60) | large(full & ndimage.binary_dilation(large(full, 8) & ndimage.binary_dilation(inner | built, np.ones((3, 3)), 2), np.ones((3, 3)), 200, mask=full), 8)
    # A tree in the pavement has its own piece of soil.
    leaves, gone, soil = ndimage.gaussian_filter(np.nan_to_num(raw), 1.5), [], np.ones(shape, np.float32)
    for x, y, h, n in pits:
        qy, qx = int((y - b0) / PX), int((x - a0) / PX)
        if 0 <= qy < shape[0] and 0 <= qx < shape[1]:
            if full[qy, qx] and leaves[qy, qx] < (.1 if h < 4.5 else .02) and (h < 4.5 or photo[:, qy, qx].sum() > 330):
                gone.append(n)                           # it was a van, or it has been felled since
            else:
                at = np.s_[max(0, qy - 5):min(qy + 6, shape[0]), max(0, qx - 5):min(qx + 6, shape[1])]
                v, u = np.ogrid[at]
                soil[at] = np.minimum(soil[at], np.hypot(b0 + (v + .5) * PX - y, a0 + (u + .5) * PX - x) - 1.1 + .5)
    if not full.any():
        return {}, gone
    def calm(a, where, r):
        k = np.isfinite(a) & where
        share = ndimage.gaussian_filter(k.astype(np.float32), r)
        return np.where(share > .02, ndimage.gaussian_filter(np.where(k, a, 0), r) / np.maximum(share, 1e-6), np.nan)
    # Asphalt is as dark as the road it belongs to. Beside the roads there is only a place that is wide enough to turn on.
    road = c.burn([(g.Buffer(max(r - .7, .5)), 1) for g, r, k in ways if k == ASPHALT]) > 0
    own = calm(bright, road, 12)
    level = calm(bright, full, 5)
    dark = full & (level < np.where(np.isnan(own), DARK, np.minimum(own + 6, 178))) & (crowns < .35)
    dark = large(grown(grown(dark, -2.5), 3.5) & dark, 150)
    dark = grown(grown(dark, 1.5), -1.5) & full
    mark, count = ndimage.label(dark, np.ones((3, 3)))
    touch = np.zeros(count + 1, bool)
    touch[np.unique(mark[grown(road, 2)])] = True
    dark &= touch[mark] | large(dark, 500)
    known = [(ogr.CreateGeometryFromWkb(g), 1 + (k == ASPHALT)) for g, k in squares if k]
    if known:
        known = c.burn(known)
        dark = (dark | (known == 2)) & full & (known != 1)
    # Kerbs are round where roads meet.
    whole = c.burn([(g.Buffer(r), 1) for g, r, k in ways if k == ASPHALT]) > 0
    meet = c.burn([(ogr.CreateGeometryFromWkt(f'POINT({p[e][0]} {p[e][1]})').Buffer(w / 2 + 7), 1) for k, w, _, p in roads for e in (0, -1) if k == ASPHALT and w > 2.4]) > 0
    dark |= grown(grown(whole, 5), -5) & meet & full
    dark |= full & ~dark & ~large(full & ~dark, 12) & grown(dark, 1)
    # Bare ground is yellower than paving.
    light, rest = photo.sum(0), full & ~dark
    brown = rest & (calm(np.where(light > 330, (photo[1] - photo[2]) / np.maximum(light, 1), np.nan), rest, 10) > .031)
    brown = large(grown(grown(brown, -1.5), 2.5) & brown, 80)
    brown |= rest & ~brown & ~large(rest & ~brown, 40) & grown(brown, 1)
    order, out = [DIRT, GRAVEL, SLABS, PAVED, ASPHALT], {}
    above = c.burn([(g.Buffer(max(r - .4, .2)), order.index(k) + 1) for g, r, k in sorted(shapes, key=lambda q: order.index(q[2]))])
    for kind, mask in ((GRAVEL, brown), (PAVED, rest & ~brown), (ASPHALT, dark)):
        if not mask.any():
            continue
        # It goes on for a bit under walls and under what is painted later, so no gap opens at the seam.
        mask = ndimage.binary_dilation(mask, np.ones((3, 3)), 3, mask=mask | built | (above > order.index(kind)) | (full if kind != ASPHALT else False))
        z = np.minimum(ndimage.gaussian_filter(mask.astype(np.float32), 2), soil)
        # Its own square and a metre more.
        u0, v0, u1, v1 = (round(v / PX) for v in (x0 - a0, y0 - b0, min(x0 + TILE, a1) - a0, min(y0 + TILE, b1) - b0))
        u0, v0, u1, v1 = max(u0 - 2, 0), max(v0 - 2, 0), min(u1 + 2, shape[1]), min(v1 + 2, shape[0])
        z = np.pad(z[v0:v1, u0:u1], 1)
        points, offsets = contourpy.contour_generator(z=z, fill_type='OuterOffset').filled(.5, 9)
        for p, o in zip(points, offsets):
            rings = [[(a0 + (u0 + u - .5) * PX, b0 + (v0 + v - .5) * PX) for u, v in p[m:n]] for m, n in zip(o, o[1:])]
            size = [abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:]))) / 2 for r in rings]
            if size[0] > 6:
                out.setdefault(kind, []).append(plain([(r, s_) for r, s_ in zip(rings, size) if s_ > .4]))
    return out, gone


def areas(roads, houses, x, y, h):
    """{kind: [[ring, holes...]]} for the whole map, and which of the trees stay."""
    grid = {}
    def put(key, box, thing):
        for i in range(int((box[0] - EDGE) // TILE), int((box[1] + EDGE) // TILE) + 1):
            for j in range(int((box[2] - EDGE) // TILE), int((box[3] + EDGE) // TILE) + 1):
                grid.setdefault((i, j), ([], [], [], [], []))[key].append(thing)
    for r in roads:
        # Long roads are cut, so that a square gets only its own part.
        for k in range(0, len(r[3]) - 1, 12):
            p = r[3][k:k + 13]
            put(0, (min(q[0] for q in p), max(q[0] for q in p), min(q[1] for q in p), max(q[1] for q in p)), (*r[:3], p))
    for g in houses:
        put(1, g.GetEnvelope(), g.ExportToWkb())
    for p in zip(x, y, h, range(len(x))):
        i, j = int(p[0] // TILE), int(p[1] // TILE)
        if (i, j) in grid:
            put(2, (p[0], p[0], p[1], p[1]), p)
    for g, a in geo.bdot('PTPL_A'):
        put(3, g.GetEnvelope(), (g.ExportToWkb(), SURFACE.get(a['MATERIALNAWIERZCHNI'])))
    # Leaves on graves and water are dark too; the paving on the beach is gone.
    for g in [BEACH] + [g for c in ('KUSC_A', 'PTWP_A') for g, _ in geo.bdot(c)] + [g.Buffer(a['SZEROKOSC'] / 2 + 1) for c in ('SWRS_L', 'SWKN_L') for g, a in geo.bdot(c) if a['POLOZENIE'] == 'na powierzchni']:
        put(4, g.GetEnvelope(), g.ExportToWkb())
    jobs = [(i * TILE, j * TILE, *q) for (i, j), q in sorted(grid.items()) if (q[0] or q[1]) and 0 <= i * TILE < W * CELL and 0 <= j * TILE < H * CELL]
    out, seen, stay = {ASPHALT: [], PAVED: [], GRAVEL: []}, set(), np.ones(len(x), bool)
    with ProcessPoolExecutor(32) as pool:
        for job, found in zip(jobs, pool.map(tile, jobs, chunksize=2)):
            if found is not None:
                seen.add((job[0] // TILE, job[1] // TILE))
                stay[found[1]] = False
                for kind, list_ in found[0].items():
                    out[kind] += list_
    # Elsewhere the squares of the database, with a hole for every tree.
    x, y = x[stay], y[stay]
    for g, a in geo.bdot('PTPL_A'):
        kind = SURFACE.get(a['MATERIALNAWIERZCHNI'])
        for p in geo.polygons(g) if kind and kind != DIRT else []:
            ring = simplify(geo.points(p))
            if (ring[0][0] // TILE, ring[0][1] // TILE) in seen or not inside(ring):
                continue
            x0, x1, y0, y1 = p.GetEnvelope()
            holes = [[(u - .8, v - .8), (u - .8, v + .8), (u + .8, v + .8), (u + .8, v - .8), (u - .8, v - .8)] for u, v in zip(x, y)
                     if x0 < u < x1 and y0 < v < y1 and p.Contains(ogr.CreateGeometryFromWkt(f'POINT({u} {v})'))]
            out.setdefault(kind, []).append([ring] + holes)
    print({k: len(v) for k, v in out.items()}, f'{int((~stay).sum())} trees do not stand on hard ground')
    return out, stay
