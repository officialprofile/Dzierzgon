"""Roads, paths and bridges from BDOT10k."""
import math
import numpy as np
from config import CELL, W, H
import geo

ASPHALT, PAVED, SLABS, GRAVEL, DIRT = 'asphalt', 'paved', 'slabs', 'gravel', 'dirt'
SURFACE = {'masa bitumiczna': ASPHALT, 'beton': ASPHALT, 'płyty betonowe': SLABS, 'kostka prefabrykowana': PAVED, 'kostka kamienna': PAVED, 'bruk': PAVED,
           'klinkier': PAVED, 'tłuczeń': GRAVEL, 'żwir': GRAVEL, 'grunt stabilizowany': GRAVEL}
WOOD, ROAD = 0, 2                                        # kinds of bridges, as in src/bridges.js


def inside(pts):
    return len(pts) > 1 and any(0 <= x < W * CELL and 0 <= y < H * CELL for x, y in pts)


def simplify(pts, tolerance=.4):
    """Douglas-Peucker."""
    keep, todo = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while todo:
        a, b = todo.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        far, at = tolerance, None
        for i in range(a + 1, b):
            px, py = pts[i][0] - ax, pts[i][1] - ay
            t = max(0, min(1, (px * dx + py * dy) / (dx * dx + dy * dy or 1)))
            d = math.hypot(px - t * dx, py - t * dy)
            if d > far:
                far, at = d, i
        if at:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def coded(pts):
    """Decimetres: the first point, then steps."""
    q = [(round(x * 10), round(y * 10)) for x, y in pts]
    return [c for a, b in zip([(0, 0)] + q, q) for c in (b[0] - a[0], b[1] - a[1])]


def joined(ways):
    """Pieces with the same look, one behind the other, become one line."""
    key = lambda p: (round(p[0], 1), round(p[1], 1))
    ends, out, used = {}, [], set()
    for i, (look, pts) in enumerate(ways):
        for p in (pts[0], pts[-1]):
            ends.setdefault(key(p), []).append(i)
    for i, (look, pts) in enumerate(ways):
        if i in used:
            continue
        used.add(i)
        pts = list(pts)
        for _ in range(2):
            while True:
                at = [k for k in ends[key(pts[-1])] if k not in used and ways[k][0] == look]
                if len(at) != 1 or len(ends[key(pts[-1])]) != 2:
                    break
                used.add(at[0])
                more = ways[at[0]][1]
                pts += (more if key(more[0]) == key(pts[-1]) else more[::-1])[1:]
            pts.reverse()
        out.append((look, pts))
    return out


def lines():
    """Roads and paths of the database: [(kind, width, main road, points)]."""
    ways = []
    for g, a in geo.bdot('SKJZ_L'):
        kind = SURFACE.get(a['MATERIALNAWIERZCHNI'], DIRT)
        wide = a['SZEROKOSCNAWIERZCHNI'] or {ASPHALT: 5, PAVED: 4.5, SLABS: 3, GRAVEL: 3, DIRT: 2.6}[kind]
        ways += [((kind, float(wide), a['KLASADROGI'] in ('droga główna', 'droga zbiorcza')), pts) for pts in geo.lines(g)]
    for g, a in geo.bdot('SKRP_L'):
        kind = SURFACE.get(a['MATERIALNAWIERZCHNI'], DIRT)
        ways += [((kind, float(a['SZEROKOSC'] or 1.5), False), pts) for pts in geo.lines(g)]
    return [(kind, wide, main, simplify(pts)) for (kind, wide, main), pts in joined([w for w in ways if inside(w[1])])]


def roads(flat, squares):
    """{lines: {kind: [[width in dm, steps...]]}, areas: {kind: [[steps of the outline, steps of every hole]]}}.

    squares: {kind: [rings]} (streets.py)."""
    lines = {k: [] for k in (ASPHALT, PAVED, SLABS, GRAVEL, DIRT)}
    for kind, wide, _, pts in flat:
        lines[kind].append([round(wide * 10)] + coded(pts))
    areas = {k: [[coded(r) for r in rings] for rings in squares.get(k, [])] for k in (ASPHALT, PAVED, GRAVEL, SLABS)}
    return {'lines': lines, 'areas': areas}


def scanned(points, a, b, half):
    """The deck between a and b as the scan saw it: (start, end, height at both), in metres from a; None where it saw none."""
    l = math.dist(a, b)
    u, v = (b[0] - a[0]) / l, (b[1] - a[1]) / l
    x, y = points[:, 0] - a[0], points[:, 1] - a[1]
    along = x * u + y * v
    k = (abs(y * u - x * v) < half) & (along > -12) & (along < l + 12)
    metre, z = np.floor(along[k]).astype(int), points[k, 2]
    top = {m: float(np.median(z[metre == m])) for m in np.unique(metre).tolist() if (metre == m).sum() > 2}
    runs = []
    for m in top:                                        # roofs and trees beside the bridge are steps
        if runs and m - runs[-1][-1] < 3 and abs(top[m] - top[runs[-1][-1]]) < .15:
            runs[-1].append(m)
        else:
            runs.append([m])
    runs = [r for r in runs if len(r) > max(2, .6 * l) and r[0] < l / 2 + 2 and r[-1] > l / 2 - 3]
    if runs:
        r = max(runs, key=len)
        return r[0], r[-1] + 1, *(float(np.mean([top[m] for m in q])) for q in (r[:3], r[-3:]))


def bridges(bare, ground, points):
    """[kind, width, height at both ends, steps...] in decimetres. bare(x, y): height of the ground, ground(x, y): the same with the beds
    of the rivers, points: those of the scan on roofs and decks.

    A deck runs from the road on one side to the road on the other. One that the scan has not seen lies as high as the road, or as
    the lower bank where it would be steep."""
    out = []
    # The map cuts some of them in two.
    whole = joined([((a['RODZAJ'], float(a['SZEROKOSC'] or 3)), pts) for g, a in geo.bdot('BUIN_L') if a['RODZAJ'] in ('most', 'kładka', 'wiadukt') for pts in geo.lines(g) if inside(pts)])
    for (sort, wide), pts in whole:
        l = math.dist(pts[0], pts[-1]) or 1
        ux, uy = (pts[-1][0] - pts[0][0]) / l, (pts[-1][1] - pts[0][1]) / l
        at = lambda d: (pts[0][0] + ux * d, pts[0][1] + uy * d)
        deck = scanned(points, pts[0], pts[-1], wide / 2)
        # An embankment is worn at its end: a road reaches its height some metres further.
        far, rise = (4, 0) if sort == 'kładka' else (12, .05)
        start, end, *tops = deck or (0, l, *(max(bare(*at(e + s * d)) - rise * d for d in range(far + 1)) for e, s in ((0, -1), (l, 1))))
        if not deck and abs(tops[0] - tops[1]) > .08 * l:
            tops = [min(tops)] * 2
            low = min(np.arange(0, l, .5).tolist(), key=lambda d: ground(*at(d)))
            if ground(*at(low)) < tops[0] - .5:
                start = end = low
        # Outwards until the ground is as high as the deck.
        ends = []
        for d, s, z, edge in ((start, -1, tops[0], 0), (end, 1, tops[1], l)):
            reach = [d + s * k / 2 for k in range(int(2 * max(0, s * (edge - d))) + 25)]
            ends.append(next((q for q in reach if ground(*at(q)) > z - .15), max(reach, key=lambda q: ground(*at(q)))))
        inner = [p for p in pts[1:-1] if ends[0] + .5 < (p[0] - pts[0][0]) * ux + (p[1] - pts[0][1]) * uy < ends[1] - .5]
        out.append([WOOD if sort == 'kładka' else ROAD, round(wide * 10)] + [round(z * 10) for z in tops] + coded([at(ends[0]), *inner, at(ends[1])]))
    return out


def beside(spans, x, y, top):
    """Which trees stay: a trunk that would come up through a bridge was its railing. top: height of the trees' tips."""
    stay = np.ones(len(x), bool)
    for _, wide, *ends in spans:
        p = np.cumsum(np.reshape(ends[2:], (-1, 2)), 0) / 10
        for a, b in zip(p, p[1:]):
            l = math.dist(a, b) or 1
            u, v = (b - a) / l
            along, off = (x - a[0]) * u + (y - a[1]) * v, abs((y - a[1]) * u - (x - a[0]) * v)
            stay &= (along < 0) | (along > l) | (off > wide / 20 + .9) | (top < min(ends[:2]) / 10 - 1)
    return stay
