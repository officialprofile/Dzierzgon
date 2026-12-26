"""Buildings of BDOT10k and of the land register cut into rectangles. The eaves, the ridge, the shape of the roof, its dormers and
chimneys are fitted to the points of the laser scan, its colour comes from the photo."""
import gzip, math, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from osgeo import ogr
from scipy import ndimage
from config import OUT, CELL, W, H
import cloud, geo, rasters, ways

HOUSE, BARN, BLOCK, CHURCH, SHED, STACK = range(6)       # as in src/buildings.js; the last one is a chimney
FARM = {'budynek gospodarczy', 'budynek produkcyjny zwierząt hodowlanych', 'magazyn', 'młyn', 'elewator', 'wiatrak'}
LIVED = {'budynek jednorodzinny', 'dom letniskowy', 'leśniczówka', 'dom parafialny', 'budynek wielorodzinny', 'restauracja', 'przedszkole', 'apteka', 'dom weselny', 'muzeum'}
# What the letters of the land register mean for the look of a building.
REGISTER = {'m': 'budynek jednorodzinny', 'g': 'budynek gospodarczy', 't': 'garaż', 's': 'magazyn'}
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


def boxes(p, depth=4):
    """Cut an L- or T-shaped plan into a few rectangles."""
    b = box(p)
    if depth == 0 or area(p) > .93 * size(b):
        return [b]
    best = None
    for axis in (0, 1):
        for q in p:
            if b[axis] + 1 < q[axis] < b[axis + 2] - 1:
                halves = [clip(p, axis, q[axis], s) for s in (1, -1)]
                if all(len(h) > 2 for h in halves):
                    total = sum(size(box(h)) for h in halves)
                    if best is None or total < best[0]:
                        best = total, halves
    if best is None or best[0] > .97 * size(b):
        return [b]
    return [r for h in best[1] for r in boxes(h, depth - 1)]


PLAIN, HIPPED, LEAN = 0, 1, 2
THICK = .15                                              # the app draws a roof this much above its walls


def fit(z, u, v, w, l, rounds=4):
    """The roof that explains the measured heights: (eaves, slope, shape, form, error).

    Shape 0 is flat, 1 has its ridge along v and 2 along u. A lean-to rises over the whole width; with a slope below
    zero it rises the other way."""
    best = None
    for shape, form, rise in ((0, PLAIN, None), (1, PLAIN, w / 2 - abs(u)), (2, PLAIN, l / 2 - abs(v)),
                              (1 if w <= l else 2, HIPPED, np.minimum(w / 2 - abs(u), l / 2 - abs(v))),
                              (1, LEAN, u + w / 2), (2, LEAN, v + l / 2)):
        good = np.ones(len(z), bool)
        for _ in range(rounds):                          # chimneys, trees above the roof and pixels of the ground beside it do not count
            if shape:
                r, h = rise[good], z[good]
                mr, mh = r.mean(), h.mean()
                p = ((r - mr) * (h - mh)).sum() / (((r - mr) ** 2).sum() + 1e-6)
                e, away = mh - p * mr, abs(z - (mh - p * mr) - p * rise)
            else:
                e, p = np.median(z[good]), 0.
                away = abs(z - e)
            good = away <= max(.35, 2.2 * np.median(away))
            if good.sum() < 6:
                break
        error = np.minimum(away, 2).mean() * (1 if shape == 0 else (1.12, 1.2, 1.15)[form])
        if shape and not (.1 < p < 1.9 if form != LEAN else .05 < abs(p) < 1.2):
            continue
        if best is None or error < best[-1]:
            best = float(e), float(p), shape, form, float(error)
    return best


def within(b, pu, pv, edge):
    return (pu > b[0] + edge) & (pu < b[2] - edge) & (pv > b[1] + edge) & (pv < b[3] - edge)


def carve(b, pu, pv, z, depth=4):
    """Cut a rectangle where the roof makes a step or changes its shape."""
    k = within(b, pu, pv, .2)
    w, l = b[2] - b[0], b[3] - b[1]
    if depth == 0 or k.sum() < 40 or max(w, l) < 5:
        return [b]
    u, v, h = pu[k], pv[k], z[k]
    error = lambda c, m: fit(h[m], u[m] - (c[0] + c[2]) / 2, v[m] - (c[1] + c[3]) / 2, c[2] - c[0], c[3] - c[1], 2)[-1]
    whole = error(b, np.ones(len(h), bool))
    if whole < .13:
        return [b]
    best = None
    for axis, q in ((0, u), (1, v)):
        for at in np.arange(b[axis] + 2, b[axis + 2] - 1.9, max(.5, (b[axis + 2] - b[axis]) / 50)):
            m = q < at
            if min(m.sum(), (~m).sum()) < 14:
                continue
            halves = [b[:axis + 2] + tuple(at if n == axis + 2 else b[n] for n in range(axis + 2, 4)), tuple(at if n == axis else b[n] for n in range(4))]
            e = (error(halves[0], m) * m.sum() + error(halves[1], ~m) * (~m).sum()) / len(h)
            if best is None or e < best[0]:
                best = e, halves
    if best is None or best[0] > whole - max(.06, .28 * whole):
        return [b]
    return [r for c in best[1] for r in carve(c, pu, pv, z, depth - 1)]


def height(part, u, v):
    """Top of the roof of a fitted part at (u, v) in the frame of the building."""
    (a0, b0, a1, b1), eaves, slope, shape, form = part
    x, y, w, l = u - (a0 + a1) / 2, v - (b0 + b1) / 2, a1 - a0, b1 - b0
    if not shape:
        return np.full(np.shape(u), eaves, float)
    if form == LEAN:
        return eaves + slope * (x + w / 2 if shape == 1 else y + l / 2)
    side = w / 2 - abs(x) if shape == 1 else l / 2 - abs(y)
    return eaves + slope * np.maximum(np.minimum(side, l / 2 - abs(y) if shape == 1 else w / 2 - abs(x)) if form == HIPPED else side, -.6)


def reach(parts):
    """Wings of L- and T-shaped houses: their ridge runs on into the roof of the main house."""
    out = []
    for part in parts:
        b, eaves, slope, shape, form = part
        if shape and form == PLAIN:
            axis = 1 if shape == 1 else 0                # the ridge runs along this one
            half = (b[2 + (1 - axis)] - b[1 - axis]) / 2
            ridge, side = eaves + slope * half, b[1 - axis] + half
            b = list(b)
            for end, step in ((axis, -1), (axis + 2, 1)):
                for k in range(1, int(half / .5) + 4):
                    at = b[end] + step * k * .5
                    p = (at, side) if axis == 0 else (side, at)
                    tops = [float(height(o, *p)) for o in parts if o is not part and o[0][0] < p[0] < o[0][2] and o[0][1] < p[1] < o[0][3]]
                    if not tops:
                        break
                    if max(tops) >= ridge - .15:
                        b[end] = at
                        break
        out.append((tuple(b), eaves, slope, shape, form))
    return out


def tops(parts, pu, pv, z):
    """What stands out of the roofs: chimneys [(rectangle, top)] and dormers, which are parts of their own."""
    model = np.full(len(z), -1e9)
    for part in parts:
        k = within(part[0], pu, pv, 0)
        model[k] = np.maximum(model[k], height(part, pu[k], pv[k]))
    k = (z - model > .45) & (z - model < 9)
    stacks, dormers = [], []
    if k.sum() < 3:
        return stacks, dormers
    u, v, h, over = pu[k], pv[k], z[k], (z - model)[k]
    u0, v0 = u.min() - .5, v.min() - .5
    grid = np.zeros((int((u.max() - u0) / .5) + 2, int((v.max() - v0) / .5) + 2), bool)
    i, j = ((u - u0) / .5).astype(int), ((v - v0) / .5).astype(int)
    grid[i, j] = True
    mark, count = ndimage.label(grid, np.ones((3, 3)))
    mark = mark[i, j]
    for n in range(1, count + 1):
        m = mark == n
        if m.sum() < 3:
            continue
        b = u[m].min() - .1, v[m].min() - .1, u[m].max() + .1, v[m].max() + .1
        w, l = b[2] - b[0], b[3] - b[1]
        if max(w, l) < 1.7:
            if over[m].max() > .55:
                x, y = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
                w, l = np.clip(w, .5, 1.1), np.clip(l, .5, 1.1)
                stacks.append(((x - w / 2, y - l / 2, x + w / 2, y + l / 2), float(np.percentile(h[m], 90)), float(over[m].max())))
        elif m.sum() >= 10 and min(w, l) > 1.1 and max(w, l) < 14 and m.sum() > 3.2 * w * l:
            e, p, shape, form, error = fit(h[m], u[m] - (b[0] + b[2]) / 2, v[m] - (b[1] + b[3]) / 2, w, l)
            if error < .3:
                dormers.append((b, e, p, shape, form))
    return stacks, dormers


def measured(job):
    """One building -> its rectangles."""
    pts, function, floors, plan, *seen_once = job
    x0, y0, x1, y1 = box(pts)
    ix, iy = int(x0) - 4, int(y0) - 4
    reach_ = (ix, iy, int(x1) + 5, int(y1) + 5)
    top, soil = rasters.read('nmpt', *reach_), rasters.read('nmt', *reach_)
    photo, scale = rasters.read('fine', *reach_), 4
    infra = rasters.read('infra', *reach_)
    if not photo.any():                                  # outside the commune
        photo, scale = rasters.read('photo', *reach_), 2
    sides = list(zip(pts, pts[1:] + pts[:1]))
    angle = min((math.atan2(b[1] - a[1], b[0] - a[0]) for a, b in [q for q in sides if math.dist(*q) > .5] or sides),
                key=lambda a: size(box([(x * math.cos(a) + y * math.sin(a), -x * math.sin(a) + y * math.cos(a)) for x, y in pts])))
    c, s = math.cos(angle), math.sin(angle)
    turned = lambda x, y: (x * c + y * s, -x * s + y * c)
    kind = CHURCH if 'kościół' in function or 'kaplica' in function else SHED if function in SMALL or plan < 28 else BARN if function in FARM else HOUSE if function in LIVED and floors < 4 and plan < 420 else BLOCK
    parts = [p for p in boxes([turned(x, y) for x, y in pts]) if min(p[2] - p[0], p[3] - p[1]) >= 1.2]
    # What only the scan has may be gone by now: a haystack, a tent.
    if seen_once and any(green(infra, turned, ix, iy, b) for b in parts):
        return []
    # The points of the scan where they are, else the pixels of the surface model, in the frame of the building.
    p = cloud.roofs(*reach_).astype(float)
    near = np.zeros(len(p), bool)
    pu, pv = turned(p[:, 0], p[:, 1])
    for b in parts:
        near |= within(b, pu, pv, 0)
    dense = near.sum() > max(12, 2.5 * plan)
    if dense:
        z = p[:, 2]
    else:
        qy, qx = np.mgrid[:top.shape[0], :top.shape[1]] + .5
        seen = np.isfinite(top)
        (pu, pv), z = turned(qx[seen] + ix, qy[seen] + iy), top[seen]
    rim = .1 if dense else .3

    # Plans in the database are up to a metre and a half off the roofs: take the place where the roofs fit best.
    def misfit(move):
        total = .06 * math.hypot(*move)
        for b in parts:
            b = b[0] + move[0], b[1] + move[1], b[2] + move[0], b[3] + move[1]
            k = within(b, pu, pv, rim)
            if k.sum() >= 6:
                total += fit(z[k], pu[k] - (b[0] + b[2]) / 2, pv[k] - (b[1] + b[3]) / 2, b[2] - b[0], b[3] - b[1], 2)[-1] * size(b) / plan
            if dense:                                    # a roof without points under it
                total += .5 * max(0, 1 - k.sum() / (5 * size(b))) * size(b) / plan
        return total
    du, dv = min(((i / 2, j / 2) for i in range(-3, 4) for j in range(-3, 4) if math.hypot(i, j) < 3.3), key=misfit)
    parts = [(b[0] + du, b[1] + dv, b[2] + du, b[3] + dv) for b in parts]
    if dense:
        parts = [r for b in parts for r in carve(b, pu, pv, z)]
    gy, gx = np.mgrid[:soil.shape[0], :soil.shape[1]] + .5
    gu, gv = turned(gx + ix, gy + iy)
    done, floor_of, fresh = [], [], []
    for b in parts:
        w, l = b[2] - b[0], b[3] - b[1]
        edge = rim + .1 if dense else .8 if min(w, l) > 4 else .3
        inner = within(b, pu, pv, edge)
        around, new = within(b, gu, gv, -3) & np.isfinite(soil), False
        floor = float(np.median(soil[around])) if around.any() else 0.
        if inner.sum() >= 6 and np.median(z[inner]) - floor > 1.7:
            eaves, slope, shape, form, _ = fit(z[inner], pu[inner] - (b[0] + b[2]) / 2, pv[inner] - (b[1] + b[3]) / 2, w, l)
        elif inner.any() or not around.any():            # built since the flight, unless there is grass or it is a corner of a house that stood
            if green(infra, turned, ix, iy, b) or dense and size(b) < .3 * plan:
                continue
            eaves, slope, shape, form = floor + (STOREY * floors if kind not in (SHED,) else 2.4), .55 if kind in (HOUSE, BARN) else 0, 1 if w <= l else 2, PLAIN
            shape, new = shape if slope else 0, True
        else:                                            # too small to measure
            eaves, slope, shape, form = floor + 2.4, 0, 0, PLAIN
        done.append((b, eaves, slope, shape, form))
        floor_of.append(floor)
        fresh.append(new)
    if not done:
        return []
    stacks, dormers = tops(done, pu[near], pv[near], z[near]) if dense and kind != CHURCH and not all(fresh) else ([], [])
    out = []

    def add(part, kind, floor, new=False, rgb=None):
        (a0, b0, a1, b1), eaves, slope, shape, form = part
        u, v, w, l = (a0 + a1) / 2, (b0 + b1) / 2, a1 - a0, b1 - b0
        run = (w if shape == 1 else l) / (1 if form == LEAN else 2)
        if slope < 0:                                    # rises the other way: measure from the low side
            eaves += slope * run
        eaves = min(max(eaves - THICK, floor + 1.9), floor + 45)
        rise = abs(slope) * run if shape else 0
        rgb = colour(photo, scale, c, s, ix, iy, u, v, w, l) if rgb is None else rgb
        turn = angle + (math.pi if slope < 0 else 0)
        if shape == 2 or shape == 0 and w > l:           # the ridge runs along the length, the high side of a lean-to lies across
            w, l, turn = l, w, turn + math.pi / 2
        out.append([u * c - v * s, u * s + v * c, w, l, turn, eaves, rise, kind, form + 16 * bool(out), *rgb, floor, new, floors])

    for part, long, floor, new in zip(done, reach(done), floor_of, fresh):
        add(long, kind, floor, new)
        out[-1][8] += 8 * bool(stacks)
        if kind == CHURCH and not new:
            b = part[0]
            m = within(b, pu, pv, rim)
            out += towers(out[-1], z[m], z[m] - height(part, pu[m], pv[m]), pu[m] - (b[0] + b[2]) / 2, pv[m] - (b[1] + b[3]) / 2, angle)
    for part in dormers:
        add(part, SHED if kind == SHED else BLOCK if kind == BLOCK else HOUSE, floor_of[0], rgb=out[0][9:12])
    for b, high, _ in stacks:
        add((b, high, 0, 0, PLAIN), STACK, floor_of[0], rgb=(70, 62, 58))
    # A side in the shade is blue and dark: it has the colour of the sunny one.
    roofs = [r for r in out if r[7] != STACK]
    shaded = [r for r in roofs if scale == 4 and sum(r[9:12]) < 125 and r[11] > r[10] - 3]
    sunny = [r for r in roofs if r not in shaded]
    for r in shaded:
        r[9:12] = max(sunny, key=lambda q: q[2] * q[3])[9:12] if sunny else np.clip(np.array(r[9:12]) * (2.3, 1.9, 1.5), 0, 255)
    return out


def green(infra, turned, ix, iy, b):
    """Is there grass or a crown of a tree in place of a roof? Leaves are bright in the near infrared."""
    qy, qx = (np.mgrid[:infra.shape[1], :infra.shape[2]] + .5) / 4
    k = within(b, *turned(qx + ix, qy + iy), .3) & (infra[0] > 0)
    near, red = infra[0][k].astype(float), infra[1][k].astype(float)
    return k.any() and np.mean((near - red) / (near + red) > .12) > .6


def colour(photo, scale, c, s, ix, iy, u, v, w, l):
    """Colour of the roof: the brighter half of its pixels, so that the shaded side does not count."""
    qy, qx = (np.mgrid[:photo.shape[1], :photo.shape[2]] + .5) / scale
    across, along = (qx + ix) * c + (qy + iy) * s - u, -(qx + ix) * s + (qy + iy) * c - v
    k = (abs(across) < w / 2 - .5) & (abs(along) < l / 2 - .5)
    rgb = photo[:, k] if k.sum() > 3 else np.array([[110], [100], [95]])
    light = rgb.mean(0)
    rgb = rgb[:, light >= np.median(light)]
    # A tall building leans on the photo and shows its walls: where tiles are seen, only they count.
    tiles = rgb[0] > 1.22 * rgb[1].astype(float)
    rgb = np.median(rgb[:, tiles] if tiles.mean() > .3 else rgb, 1)
    # The haze between the ground and the camera has washed the colours out.
    if scale == 2:
        return np.clip(rgb.mean() + 1.5 * (rgb - rgb.mean()) - 12, 0, 255)
    return 230 * (np.clip(rgb.mean() + 1.3 * (rgb - rgb.mean()), 0, 255) / 255) ** 1.4


def towers(church, z, over, across, along, angle):
    """What stands out of the roof of a church by more than 3.5 m: the same columns as in measured()."""
    x, y, w, l = church[:4]
    k = over > 3.5
    if k.sum() < 6:
        return
    i, j = (across[k] + w).astype(int), (along[k] + l).astype(int)
    grid = np.zeros((int(2 * w) + 2, int(2 * l) + 2), bool)
    grid[i, j] = True
    marks, count = ndimage.label(grid)
    for n in range(1, count + 1):
        m = marks[i, j] == n
        u, v, h = across[k][m], along[k][m], z[k][m]
        (a0, a1), (b0, b1) = np.percentile(u, (2, 98)), np.percentile(v, (2, 98))
        wide, deep = a1 - a0 + .5, b1 - b0 + .5
        if 2.5 < min(wide, deep) and max(wide, deep) < 13 and len(h) > .6 * wide * deep:
            c, s, du, dv = math.cos(angle), math.sin(angle), (a0 + a1) / 2, (b0 + b1) / 2
            foot, tip = np.percentile(h, (20, 99.5))
            # The rectangle of the church may be turned by a quarter against its frame: its middle is the same.
            yield [x + du * c - dv * s, y + du * s + dv * c, wide, deep, angle, foot, max(tip - foot, 1.5), CHURCH, HIPPED + 16, *church[9:]]


def forgotten(parts):
    """Rows of garages, annexes and sheds that stand in the scan, but in no database: [plan] cut from the points under no known roof."""
    p = np.load(os.path.join(cloud.WORK, 'roof.npy'))
    cell, wide = .5, int(W * CELL / .5)
    known = np.zeros((int(H * CELL / cell), wide), bool)
    for x, y, w, l, turn in parts[:, :5]:
        r, c, s = math.hypot(w, l) / 2 + 1, math.cos(turn), math.sin(turn)
        j0, i0 = max(0, int((y - r) / cell)), max(0, int((x - r) / cell))
        qy, qx = np.mgrid[j0:int((y + r) / cell) + 1, i0:int((x + r) / cell) + 1]
        dx, dy = (qx + .5) * cell - x, (qy + .5) * cell - y
        part = known[j0:j0 + qx.shape[0], i0:i0 + qx.shape[1]]
        part |= ((abs(dx * c + dy * s) < w / 2 + .7) & (abs(dy * c - dx * s) < l / 2 + .7))[:part.shape[0], :part.shape[1]]
    j, i = (p[:, 1] / cell).astype(int), (p[:, 0] / cell).astype(int)
    free = ~known[j, i]
    p, j, i = p[free], j[free], i[free]
    seen = np.zeros_like(known)
    seen[j, i] = True
    mark, count = ndimage.label(ndimage.binary_opening(ndimage.binary_closing(seen, iterations=1), np.ones((3, 3))))
    mine = mark[j, i]
    order = np.argsort(mine, kind='stable')
    start = np.searchsorted(mine[order], np.arange(1, count + 2))
    out = []

    def cut(q, z, c, s, depth=3):
        a, b = (np.percentile(q, k, axis=0) for k in (.5, 99.5))
        side = b - a
        if min(side) < 1.8 or side[0] * side[1] < 8 or len(q) < 25:
            return
        full = len(set(zip(*((q - a) // .7).astype(int).T))) / np.prod(np.ceil(side / .7))
        if full < .78 and depth:
            halves = []
            for axis in (0, 1):
                for at in np.arange(a[axis] + 1.5, b[axis] - 1.4, .5):
                    m = q[:, axis] < at
                    if min(m.sum(), (~m).sum()) > 12:
                        halves.append((sum(np.prod(np.ptp(q[k], axis=0)) for k in (m, ~m)), axis, at))
            if halves and min(halves)[0] < .93 * np.prod(side):
                _, axis, at = min(halves)
                for m in (q[:, axis] < at, q[:, axis] >= at):
                    cut(q[m], z[m], c, s, depth - 1)
                return
        middle = (a + b) / 2
        if full > .62 and len(q) > 3 * side[0] * side[1] and fit(z, q[:, 0] - middle[0], q[:, 1] - middle[1], *side)[-1] < .3:
            out.append([(u * c - v * s, u * s + v * c) for u, v in ((a[0], a[1]), (b[0], a[1]), (b[0], b[1]), (a[0], b[1]))])

    for n in range(count):
        q = p[order[start[n]:start[n + 1]]].astype(float)
        if len(q) < 25:
            continue
        turned = lambda t: np.stack([q[:, 0] * math.cos(t) + q[:, 1] * math.sin(t), q[:, 1] * math.cos(t) - q[:, 0] * math.sin(t)], 1)
        best = min(np.arange(0, math.pi / 2, math.pi / 90), key=lambda t: np.prod(np.ptp(turned(t), axis=0)))
        cut(turned(best), q[:, 2], math.cos(best), math.sin(best))
    return out


def off_roads(found):
    """Without what stands on a road or in the water: small bridges, lorries, piers (see marks.py)."""
    grid, out = {}, []

    def file(g, most):
        x0, x1, y0, y1 = g.GetEnvelope()
        for i in range(int(x0 // 50), int(x1 // 50) + 1):
            for j in range(int(y0 // 50), int(y1 // 50) + 1):
                grid.setdefault((i, j), []).append((g, most))
    for g, _ in geo.bdot('PTWP_A'):
        file(g, .5)
    for kind, wide, _, pts in ways.lines():
        for k in range(len(pts) - 1):
            file(ogr.CreateGeometryFromWkt('LINESTRING(' + ','.join(f'{x} {y}' for x, y in pts[k:k + 2]) + ')').Buffer(wide / 2), .04)
    for p in found:
        g = ogr.CreateGeometryFromWkt('POLYGON((' + ','.join(f'{x} {y}' for x, y in p + p[:1]) + '))')
        x0, x1, y0, y1 = g.GetEnvelope()
        near = [q for i in range(int(x0 // 50), int(x1 // 50) + 1) for j in range(int(y0 // 50), int(y1 // 50) + 1) for q in grid.get((i, j), ())]
        if all(g.Intersection(q).Area() < most * area(p) for q, most in near):
            out.append(p)
    return out


def plans(parts):
    """The rectangles under all roofs as geometries."""
    out = []
    for x, y, w, l, turn in parts[parts[:, 7] != STACK][:, :5]:
        c, s = math.cos(turn), math.sin(turn)
        ring = [(x + u * c - v * s, y + u * s + v * c) for u, v in ((-w / 2, -l / 2), (w / 2, -l / 2), (w / 2, l / 2), (-w / 2, l / 2), (-w / 2, -l / 2))]
        out.append(ogr.CreateGeometryFromWkt('POLYGON((' + ','.join(f'{a} {b}' for a, b in ring) + '))'))
    return out


def buildings():
    """Columns in buildings.gz: x, y, width, length (dm), turn (mrad), eaves above sea level (dm), ridge above the eaves (dm),
    type + 8 x form of the roof (0 gabled or flat, 1 hipped, 2 lean-to) + 64 where the chimneys are known + 128 for a further part
    of the building before it, colour of the roof (red << 16 | green << 8 | blue)."""
    # The hut at the weir is larger than its plan.
    larger = {(10304, 8463): [(10301.6, 8461), (10306.4, 8461), (10306.4, 8465.6), (10301.6, 8465.6)]}
    fits = lambda pts: len(pts) > 2 and area(pts) > 7 and all(12 < x < W * CELL - 12 and 12 < y < H * CELL - 12 for x, y in pts)
    jobs = []
    for g, a in geo.bdot('BUBD_A'):
        if a['KATEGORIAISTNIENIA'] in ('w budowie',):
            continue
        for p in geo.polygons(g):
            pts = geo.points(p)[:-1]
            if fits(pts):
                jobs.append((pts, a['PRZEWAZAJACAFUNKCJABUDYNKU'] or '', int(a['LICZBAKONDYGNACJI'] or 1), area(pts)))
    for g, a in geo.register():
        for p in geo.polygons(g):
            pts = larger.get((round(p.Centroid().GetX()), round(p.Centroid().GetY())), geo.points(p)[:-1])
            if fits(pts):
                jobs.append((pts, REGISTER.get(a['RODZAJ'], ''), int(a['KONDYGNACJE_NADZIEMNE'] or 1), area(pts)))
    # Greenhouses and roofed places are not buildings on the map.
    for g, a in geo.bdot('OIOR_A'):
        if a['RODZAJ'] != 'ruina zabytkowa':
            jobs += [(geo.points(p)[:-1], 'garaż', 1, p.Area()) for p in geo.polygons(g) if p.Area() > 12]
    with ProcessPoolExecutor(20) as pool:
        out = [r for part in pool.map(measured, jobs, chunksize=16) for r in part]
        more = off_roads(forgotten(np.array(out)))
        # Long and narrow ones are garages.
        more = [(p, 'garaż' if min(math.dist(p[0], p[1]), math.dist(p[1], p[2])) < 7.5 else 'budynek gospodarczy', 1, area(p), True) for p in more if fits(p)]
        out += [r for part in pool.map(measured, more, chunksize=16) for r in part]
    print(f'{len(more)} found in the scan alone')
    a = np.array(out)
    roofs, form = a[:, 7] != STACK, a[:, 8] % 8
    shapes = [((a[:, 6] == 0) & roofs).sum(), *(((a[:, 6] > 0) & (form == k)).sum() for k in (PLAIN, HIPPED, LEAN))]
    print(f'{len(jobs)} buildings, {len(a)} parts: chimneys {(~roofs).sum()}, flat {shapes[0]}, gabled {shapes[1]}, hipped {shapes[2]}, lean-to {shapes[3]}; built since the flight: {int(a[:, 13].sum())}')
    q = np.stack([a[:, 0] * 10, a[:, 1] * 10, a[:, 2] * 10, a[:, 3] * 10, np.mod(a[:, 4], 2 * math.pi) * 1000, a[:, 5] * 10, a[:, 6] * 10,
                  a[:, 7] + 8 * a[:, 8], np.round(a[:, 9]) * 65536 + np.round(a[:, 10]) * 256 + np.round(a[:, 11])])
    with open(os.path.join(OUT, 'buildings.gz'), 'wb') as f:
        f.write(gzip.compress(np.round(q).astype('<i4').tobytes(), 9, mtime=0))
    return a
