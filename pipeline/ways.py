"""Roads, paths and bridges from BDOT10k, marked trails from OpenStreetMap."""
import math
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


def roads():
    """{lines: {kind: [[width in dm, steps...]]}, areas: {kind: [steps]}} and the same lines as [(kind, width, main road, points)]."""
    ways = []
    for g, a in geo.bdot('SKJZ_L'):
        kind = SURFACE.get(a['MATERIALNAWIERZCHNI'], DIRT)
        wide = a['SZEROKOSCNAWIERZCHNI'] or {ASPHALT: 5, PAVED: 4.5, SLABS: 3, GRAVEL: 3, DIRT: 2.6}[kind]
        ways += [((kind, float(wide), a['KLASADROGI'] in ('droga główna', 'droga zbiorcza')), pts) for pts in geo.lines(g)]
    for g, a in geo.bdot('SKRP_L'):
        kind = SURFACE.get(a['MATERIALNAWIERZCHNI'], DIRT)
        ways += [((kind, float(a['SZEROKOSC'] or 1.5), False), pts) for pts in geo.lines(g)]
    lines, flat = {k: [] for k in (ASPHALT, PAVED, SLABS, GRAVEL, DIRT)}, []
    for (kind, wide, main), pts in joined([w for w in ways if inside(w[1])]):
        pts = simplify(pts)
        lines[kind].append([round(wide * 10)] + coded(pts))
        flat.append((kind, wide, main, pts))
    areas = {ASPHALT: [], PAVED: [], GRAVEL: [], SLABS: []}
    for g, a in geo.bdot('PTPL_A'):
        kind = SURFACE.get(a['MATERIALNAWIERZCHNI'])
        areas.get(kind, []).extend(coded(simplify(geo.points(p))) for p in geo.polygons(g) if inside(geo.points(p)))
    return {'lines': lines, 'areas': areas}, flat


def bridges(ground):
    """[kind, width, height at both ends, steps...] in decimetres. ground(x, y): height of the ground."""
    out = []
    for g, a in geo.bdot('BUIN_L'):
        for pts in geo.lines(g):
            if a['RODZAJ'] not in ('most', 'kładka', 'wiadukt') or not inside(pts):
                continue
            wide = float(a['SZEROKOSC'] or 3)
            (ax, ay), (bx, by) = pts[0], pts[-1]
            l = math.dist(pts[0], pts[-1]) or 1
            ux, uy = (bx - ax) / l, (by - ay) / l
            ends = [max(ground(x + s * ux * d, y + s * uy * d) for d in (0, 1, 2, 4)) for x, y, s in ((ax, ay, -1), (bx, by, 1))]
            out.append([WOOD if a['RODZAJ'] == 'kładka' else ROAD, round(wide * 10)] + [round(e * 10) for e in ends] + coded(pts))
    return out


def trails():
    out = []
    for r in geo.osm('trails'):
        t = r['tags']
        colour = t.get('osmc:symbol', '').split(':')[0] or t.get('colour', '')
        segs = [coded(simplify(pts, .7)) for m in r['members'] if m['type'] == 'way' and m.get('geometry') for pts in [geo.line(m['geometry'])] if inside(pts)]
        if segs:
            out.append({'n': t.get('name', ''), 'c': colour, 'b': t['route'] == 'bicycle', 's': segs})
    # Painted in this order: walkers' trails lie over the others.
    return sorted(out, key=lambda t: not t['b'])
