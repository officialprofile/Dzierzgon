"""Buildings of BDOT10k cut into rectangles. The eaves, the ridge and the shape of the roof are fitted to the surface model,
its colour comes from the photo."""
import gzip, math, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy import ndimage
from config import OUT, CELL, W, H
import geo, rasters

HOUSE, BARN, BLOCK, CHURCH, SHED = range(5)              # as in src/buildings.js
FARM = {'budynek gospodarczy', 'budynek produkcyjny zwierząt hodowlanych', 'magazyn', 'młyn', 'elewator', 'wiatrak'}
LIVED = {'budynek jednorodzinny', 'dom letniskowy', 'leśniczówka', 'dom parafialny', 'budynek wielorodzinny', 'restauracja', 'przedszkole', 'apteka', 'dom weselny', 'muzeum'}
SMALL = {'garaż', 'stacja transformatorowa', 'stacja pomp', 'stacja gazowa', 'kotłownia'}
STOREY = 2.9


def area(p):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def clip(p, axis, at, sign):
    """The part of polygon p on one side of the line p[axis] = at."""
    out = []
    for a, b in zip(p, p[1:] + p[:1]):
        da, db = (a[axis] - at) * sign, (b[axis] - at) * sign
        if da >= 0:
            out.append(a)
        if da * db < 0:
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def box(p):
    xs, ys = [q[0] for q in p], [q[1] for q in p]
    return min(xs), min(ys), max(xs), max(ys)


def size(b):
    return (b[2] - b[0]) * (b[3] - b[1])


def boxes(p, depth=3):
    """Cut an L- or T-shaped plan into a few rectangles."""
    b = box(p)
    if depth == 0 or area(p) > .86 * size(b):
        return [b]
    best = None
    for axis in (0, 1):
        for q in p:
            if b[axis] + 1.5 < q[axis] < b[axis + 2] - 1.5:
                halves = [clip(p, axis, q[axis], s) for s in (1, -1)]
                if all(len(h) > 2 for h in halves):
                    total = sum(size(box(h)) for h in halves)
                    if best is None or total < best[0]:
                        best = total, halves
    if best is None or best[0] > .93 * size(b):
        return [b]
    return [r for h in best[1] for r in boxes(h, depth - 1)]


PLAIN, HIPPED, LEAN = 0, 1, 2


def fit(z, u, v, w, l):
    """The roof that explains the measured heights: (eaves, slope, shape, form, error).

    Shape 0 is flat, 1 has its ridge along v and 2 along u. A lean-to rises over the whole width; with a slope below
    zero it rises the other way."""
    best = None
    for shape, form, rise in ((0, PLAIN, np.zeros_like(u)), (1, PLAIN, w / 2 - abs(u)), (2, PLAIN, l / 2 - abs(v)),
                              (1 if w <= l else 2, HIPPED, np.minimum(w / 2 - abs(u), l / 2 - abs(v))),
                              (1, LEAN, u + w / 2), (2, LEAN, v + l / 2)):
        good = np.ones(len(z), bool)
        for _ in range(4):                               # chimneys, trees above the roof and pixels of the ground beside it do not count
            if shape:
                m = np.stack([np.ones(good.sum()), rise[good]], 1)
                (e, p), *_ = np.linalg.lstsq(m, z[good], rcond=None)
            else:
                e, p = np.median(z[good]), 0.
            away = abs(z - e - p * rise)
            good = away <= max(.35, 2.2 * np.median(away))
            if good.sum() < 6:
                break
        error = np.minimum(away, 2).mean() * (1 if shape == 0 else (1.12, 1.2, 1.15)[form])
        if shape and not (.1 < p < 1.9 if form != LEAN else .05 < abs(p) < 1.2):
            continue
        if best is None or error < best[-1]:
            best = float(e), float(p), shape, form, float(error)
    return best


def measured(job):
    """One building -> its rectangles."""
    pts, function, floors, plan = job
    x0, y0, x1, y1 = box(pts)
    ix, iy = int(x0) - 4, int(y0) - 4
    reach = (ix, iy, int(x1) + 5, int(y1) + 5)
    top, soil = rasters.read('nmpt', *reach), rasters.read('nmt', *reach)
    photo = rasters.read('photo', *reach)
    qy, qx = np.mgrid[:top.shape[0], :top.shape[1]] + .5
    angle = min((math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in zip(pts, pts[1:] + pts[:1]) if math.dist(a, b) > .5),
                key=lambda a: size(box([(x * math.cos(a) + y * math.sin(a), -x * math.sin(a) + y * math.cos(a)) for x, y in pts])))
    c, s = math.cos(angle), math.sin(angle)
    kind = CHURCH if 'kościół' in function or 'kaplica' in function else SHED if function in SMALL or plan < 28 else BARN if function in FARM else HOUSE if function in LIVED and floors < 4 and plan < 420 else BLOCK
    out, parts = [], [p for p in boxes([(x * c + y * s, -x * s + y * c) for x, y in pts]) if min(p[2] - p[0], p[3] - p[1]) >= 1.5]
    # The same pixels in the frame of the building.
    pu, pv = (qx + ix) * c + (qy + iy) * s, -(qx + ix) * s + (qy + iy) * c
    seen = np.isfinite(top)

    # Plans in the database are up to a metre and a half off the roofs: take the place where the roofs fit best.
    def misfit(move):
        total = .06 * math.hypot(*move)
        for a0, b0, a1, b1 in parts:
            u, v, w, l = pu - (a0 + a1) / 2 - move[0], pv - (b0 + b1) / 2 - move[1], a1 - a0, b1 - b0
            inner = (abs(u) < w / 2 - .3) & (abs(v) < l / 2 - .3) & seen
            if inner.sum() >= 6:
                total += fit(top[inner], u[inner], v[inner], w, l)[-1] * inner.sum() / plan
        return total
    du, dv = min(((i / 2, j / 2) for i in range(-3, 4) for j in range(-3, 4) if math.hypot(i, j) < 3.3), key=misfit)
    for a0, b0, a1, b1 in parts:
        u, v, w, l = (a0 + a1) / 2 + du, (b0 + b1) / 2 + dv, a1 - a0, b1 - b0
        across, along = pu - u, pv - v
        x, y = u * c - v * s, u * s + v * c
        edge = .8 if min(w, l) > 4 else .3
        inner = (abs(across) < w / 2 - edge) & (abs(along) < l / 2 - edge) & seen
        around = (abs(across) < w / 2 + 3) & (abs(along) < l / 2 + 3) & np.isfinite(soil)
        floor = float(np.median(soil[around])) if around.any() else 0.
        eaves, slope, shape, form = None, 0, 0, PLAIN
        new = False
        if inner.sum() >= 6 and np.median(top[inner]) - floor > 1.7:
            eaves, slope, shape, form, error = fit(top[inner], across[inner], along[inner], w, l)
        elif inner.any() or not around.any():            # built since the flight
            eaves, slope, shape, new = floor + (STOREY * floors if kind not in (SHED,) else 2.4), .55 if kind in (HOUSE, BARN) else 0, 1 if w <= l else 2, True
        else:                                            # too small to measure
            eaves = floor + 2.4
        run = (w if shape == 1 else l) / (1 if form == LEAN else 2)
        if slope < 0:                                    # rises the other way: measure from the low side
            eaves += slope * run
        eaves = min(max(eaves, floor + 1.9), floor + 45)
        rise = abs(slope) * run if shape else 0
        # Colour of the roof: the brighter half of its pixels, so that the shaded side does not count.
        k = [np.repeat(np.repeat(m, 2, 0), 2, 1) for m in ((abs(across) < w / 2 - .5) & (abs(along) < l / 2 - .5),)][0][:photo.shape[1], :photo.shape[2]]
        rgb = photo[:, k] if k.sum() > 3 else np.array([[110], [100], [95]])
        light = rgb.mean(0)
        rgb = rgb[:, light >= np.median(light)]
        # A tall building leans on the photo and shows its walls: where tiles are seen, only they count.
        tiles = rgb[0] > 1.22 * rgb[1].astype(float)
        rgb = np.median(rgb[:, tiles] if tiles.mean() > .3 else rgb, 1)
        # The haze between the ground and the camera has washed the colours out.
        rgb = np.clip(rgb.mean() + 1.5 * (rgb - rgb.mean()) - 12, 0, 255)
        turn = angle + (math.pi if slope < 0 else 0)
        if shape == 2 or shape == 0 and w > l:           # the ridge runs along the length, the high side of a lean-to lies across
            w, l, turn = l, w, turn + math.pi / 2
        out.append([x, y, w, l, turn, eaves, rise, kind, form, *rgb, floor, new, floors])
        if kind == CHURCH and not new:
            out += towers(out[-1], top, inner, across, along, angle)
    return out


def towers(church, top, inner, across, along, angle):
    """What stands out of the roof of a church by more than 4 m: the same columns as in measured()."""
    x, y, w, l, _, eaves, rise = church[:7]
    marks, count = ndimage.label(inner & (top > eaves + rise * .75 + 4))
    for k in range(1, count + 1):
        u, v, z = across[marks == k], along[marks == k], top[marks == k]
        (a0, a1), (b0, b1) = np.percentile(u, (3, 97)), np.percentile(v, (3, 97))
        wide, deep = a1 - a0 + 1, b1 - b0 + 1
        if 2.5 < min(wide, deep) and max(wide, deep) < 13 and len(z) > .6 * wide * deep:
            c, s, du, dv = math.cos(angle), math.sin(angle), (a0 + a1) / 2, (b0 + b1) / 2
            foot, tip = np.percentile(z, (20, 99))
            yield [x + du * c - dv * s, y + du * s + dv * c, wide, deep, angle, foot, max(tip - foot, 1.5), CHURCH, HIPPED, *church[9:]]


def buildings():
    """Columns in buildings.gz: x, y, width, length (dm), turn (mrad), eaves above sea level (dm), ridge above the eaves (dm),
    type + 8 x form of the roof (0 gabled or flat, 1 hipped, 2 lean-to), colour of the roof (red << 16 | green << 8 | blue)."""
    jobs = []
    for g, a in geo.bdot('BUBD_A'):
        if a['KATEGORIAISTNIENIA'] in ('w budowie',):
            continue
        for p in geo.polygons(g):
            pts = geo.points(p)[:-1]
            if len(pts) > 2 and area(pts) > 7 and all(12 < x < W * CELL - 12 and 12 < y < H * CELL - 12 for x, y in pts):
                jobs.append((pts, a['PRZEWAZAJACAFUNKCJABUDYNKU'] or '', int(a['LICZBAKONDYGNACJI'] or 1), area(pts)))
    # Greenhouses and roofed places are not buildings on the map.
    for g, a in geo.bdot('OIOR_A'):
        if a['RODZAJ'] != 'ruina zabytkowa':
            jobs += [(geo.points(p)[:-1], 'garaż', 1, p.Area()) for p in geo.polygons(g) if p.Area() > 12]
    with ProcessPoolExecutor(20) as pool:
        out = [r for part in pool.map(measured, jobs, chunksize=16) for r in part]
    a = np.array(out)
    shapes = [(a[:, 6] == 0).sum(), *(((a[:, 6] > 0) & (a[:, 8] == k)).sum() for k in (PLAIN, HIPPED, LEAN))]
    print(f'{len(jobs)} buildings, {len(a)} parts: flat {shapes[0]}, gabled {shapes[1]}, hipped {shapes[2]}, lean-to {shapes[3]}; built since the flight: {int(a[:, 13].sum())}')
    q = np.stack([a[:, 0] * 10, a[:, 1] * 10, a[:, 2] * 10, a[:, 3] * 10, np.mod(a[:, 4], 2 * math.pi) * 1000, a[:, 5] * 10, a[:, 6] * 10,
                  a[:, 7] + 8 * a[:, 8], np.round(a[:, 9]) * 65536 + np.round(a[:, 10]) * 256 + np.round(a[:, 11])])
    with open(os.path.join(OUT, 'buildings.gz'), 'wb') as f:
        f.write(gzip.compress(np.round(q).astype('<i4').tobytes(), 9, mtime=0))
    return a
