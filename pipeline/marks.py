"""Things that stand in the open: wind turbines, pylons and poles with their wires, masts, chimneys, water towers,
crosses and shrines, monuments, wells, bus stops, piers, weirs, tanks and hives."""
import math
import numpy as np
from osgeo import ogr
from scipy.spatial import cKDTree
from config import W, H, CELL
import geo, waters

TOWERS = {'turbina wiatrowa': ('turbine', 118), 'słup energetyczny': ('pylon', 28), 'komin': ('chimney', 22), 'maszt lub wieża telekomunikacyjna': ('mast', 45), 'wieża ciśnień': ('watertower', 24), 'maszt': ('mast', 18)}
THINGS = {'figura, kapliczka lub krzyż': ('cross', 3.2), 'pomnik': ('stone', 2.2), 'fontanna': ('fountain', 1.2)}
WIRE = {'linia elektroenergetyczna wysokiego napięcia': 110, 'linia elektroenergetyczna najwyższego napięcia': 220, 'linia elektroenergetyczna średniego napięcia': 15, 'linia elektroenergetyczna niskiego napięcia': 1}

# Two piers with a roof that no map has as they are: the one on Lake Kuksy was built anew after the scan, the one at Zapiecki is missing.
# Read off the photo of 2025: decks in metres from the grid origin, their height above the water, is the wood new, the roof (middle, side, turn).
PIERS = [
    ([[(7931.4, 7234.1), (7923.6, 7220.6), (7934.7, 7214.3), (7936.2, 7217.0), (7935.6, 7219.7), (7934.5, 7232.3)],
      [(7922.0, 7236.3), (7921.1, 7224.2), (7927.0, 7223.8), (7928.0, 7226.8), (7923.6, 7227.0), (7924.3, 7236.2)],
      [(7914.7, 7217.8), (7897.0, 7196.2), (7901.7, 7191.8), (7919.7, 7213.5)],
      [(7891.2, 7203.5), (7876.2, 7178.8), (7881.4, 7176.9), (7896.7, 7195.8), (7895.3, 7197.2), (7896.8, 7199.0)],
      [(7916.6, 7216.4), (7918.8, 7214.2), (7931.5, 7216.3), (7929.0, 7218.2)],
      [(7896.6, 7199.0), (7895.2, 7197.1), (7897.2, 7195.6), (7898.9, 7197.6)],
      [(7874.5, 7188.4), (7873.7, 7186.4), (7879.4, 7182.9), (7880.6, 7185.0)],
      [(7877.0, 7179.4), (7876.2, 7178.8), (7887.2, 7168.3), (7882.9, 7163.8), (7886.1, 7163.4), (7890.3, 7168.3), (7881.4, 7176.9)],
      [(7882.0, 7165.3), (7872.4, 7155.2), (7892.2, 7135.0), (7896.0, 7136.6), (7903.7, 7143.8), (7905.7, 7145.0), (7886.5, 7163.8)]], .8, True, (7928.6, 7221.9, 6.2, .55)),
    ([[(11169.0, 5558.2), (11178.6, 5545.3), (11179.8, 5546.1), (11170.2, 5559.1)]], .5, False, (11173.1, 5553.7, 4.6, .64))]


def number(v, default):
    try:
        return float(str(v).replace(',', '.').split()[0])
    except (ValueError, IndexError):
        return default


def heading(tree, turns, p):
    """Direction of the nearest road within 60 m in radians; crosses and bus stops face it."""
    d, k = tree.query(p)
    return turns[k] if d < 60 else 0.


def wires(surface, ground):
    """Overhead lines: [[kind in kV, x, y, x, y, ...]] in decimetres, one point for every pole.

    The database has the lines; poles stand where they bend, and the surface model tells where between: there is
    something thin and high on the line at a regular distance."""
    out = []
    for g, a in geo.bdot('SULN_L'):
        kv = WIRE.get(a['RODZAJ'], 15)
        for pts in geo.lines(g):
            poles = [pts[0]]
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                l = math.hypot(bx - ax, by - ay)
                usual = {220: 330, 110: 260, 15: 75, 1: 42}[kv]
                n = max(1, round(l / usual))
                last = 0
                for k in range(1, n):
                    # Within a quarter of the span to both sides the highest thing on the line is the pole.
                    t = np.arange(max(last + 12, l * (k - .3) / n), l * (k + .3) / n, 1.)
                    if len(t):
                        x, y = ax + (bx - ax) * t / l, ay + (by - ay) * t / l
                        h = surface(x, y) - ground(x, y)
                        near = np.maximum.reduce([surface(x + dx, y + dy) - ground(x + dx, y + dy) for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))])
                        m = int(np.nanargmax(near)) if np.nanmax(near) > 5 else int(np.argmin(abs(t - l * k / n)))
                        last = t[m]
                    else:
                        last = l * k / n
                    poles.append((ax + (bx - ax) * last / l, ay + (by - ay) * last / l))
                poles.append((bx, by))
            if all(0 < x < W * CELL and 0 < y < H * CELL for x, y in poles):
                out.append([kv] + [round(v * 10) for p in poles for v in p])
    return out


def marks(ground, surface, roads):
    """[{k: shape, p: [east, north, ground, height] in decimetres, t: turn in mrad}]"""
    inside = lambda x, y: 20 < x < W * CELL - 20 and 20 < y < H * CELL - 20
    dm = lambda *v: [round(float(a) * 10) for a in v]
    at, turns = [], []
    for r in roads:
        for (ax, ay), (bx, by) in zip(r, r[1:]):
            n = max(1, int(math.hypot(bx - ax, by - ay) / 8))
            for k in range(n):
                at.append((ax + (bx - ax) * k / n, ay + (by - ay) * k / n))
                turns.append(math.atan2(by - ay, bx - ax))
    tree, out = cKDTree(at), []

    def add(k, x, y, tall, turn=0.):
        if inside(x, y):
            out.append({'k': k, 'p': dm(x, y, ground(x, y), tall), 't': round(turn * 1000)})

    def measured(x, y, r, default, least):
        """How high it stands in the surface model, if it was there."""
        q = np.arange(-r, r + .1, 1.)
        u, v = np.meshgrid(q, q)
        h = np.nanmax(surface(x + u.ravel(), y + v.ravel())) - ground(x, y)
        return float(h) if h > least else default

    for g, a in geo.bdot('BUWT_P'):
        k, tall = TOWERS[a['RODZAJ']]
        x, y = g.GetX(), g.GetY()
        if k == 'turbine':
            whole = number(a.get('WYSOKOSC'), 0)
            # The tower and the rotor share the height to the tip.
            tall = whole * .65 if whole > 100 else whole or tall
        else:
            tall = number(a.get('WYSOKOSC'), 0) or measured(x, y, 2, tall, 8)
        add(k, x, y, tall, .9 if k == 'turbine' else heading(tree, turns, (x, y)))
    crosses = [(geo.local([(c['lon'], c['lat'])])[0], e['tags']) for e in geo.osm('places') for c in [e.get('center', e)] if 'lon' in c]
    for g, a in geo.bdot('OIOR_P'):
        if a['RODZAJ'] in THINGS:
            k, tall = THINGS[a['RODZAJ']]
            x, y = g.GetX(), g.GetY()
            if k == 'cross' and any(t.get('historic') == 'wayside_shrine' and math.dist(q, (x, y)) < 25 for q, t in crosses):
                k, tall = 'shrine', 2.8
            add(k, x, y, tall, heading(tree, turns, (x, y)))
    for g, a in geo.bdot('OIKM_P'):
        x, y = g.GetX(), g.GetY()
        d, m = tree.query((x, y))
        # Beside the road, facing it.
        if d < 25:
            t = turns[m]
            side = math.copysign(1, (x - at[m][0]) * -math.sin(t) + (y - at[m][1]) * math.cos(t) or 1)
            x, y = at[m][0] - math.sin(t) * side * 5.5, at[m][1] + math.cos(t) * side * 5.5
            add('stop', x, y, 2.6, t + (math.pi if side > 0 else 0))
    for g, a in geo.bdot('BUZT_P'):
        x, y = g.GetX(), g.GetY()
        add('silo', x, y, measured(x, y, 2, 8, 2.5))
    for q, t in crosses:
        if t.get('man_made') == 'beehive':
            add('hive', *q, 1.1, heading(tree, turns, q))
    return out + piers(inside, dm) + weirs(dm)


def strip(pts, half):
    """The outline of a line that is 2 half wide."""
    ways = [((bx - ax) / l, (by - ay) / l) for (ax, ay), (bx, by) in zip(pts, pts[1:]) for l in [math.hypot(bx - ax, by - ay) or 1]]
    left, right = [], []
    for (x, y), (ux, uy), (vx, vy) in zip(pts, ways[:1] + ways, ways + ways[-1:]):
        k = half / max(.3, 1 + ux * vx + uy * vy)        # sharp bends are cut off
        dx, dy = -(uy + vy) * k, (ux + vx) * k
        left.append((x + dx, y + dy))
        right.append((x - dx, y - dy))
    return right + left[::-1]


def weirs(dm):
    """[{k: 'weir', l: the crest from the left bank, fall and walls: [past the crest, height], white: metres of foam}] and the footbridge over the first."""
    flat = lambda pts: [dm(*q) for q in pts]
    bridge = [waters.past(waters.WEIRS[0], d, s) for d, s in ((-2.7, -.8), (-2.7, 9.4), (-1.4, 9.4), (-1.4, -.8), (-2.7, -.8))]
    return [{'k': 'weir', 'l': flat(w['crest']), 'fall': flat(w['fall']), 'walls': flat(w['walls']), 'white': w['white']} for w in waters.WEIRS] + [{'k': 'pier', 'l': flat(bridge), 'h': 19, 'rail': 1}]


def piers(inside, dm):
    """[{k: 'pier', l: closed outline against the clock, h: height above the water, new: pale wood, r: roof as middle, side, turn in mrad}]"""
    out, known = [], []

    def add(ring, high=.5, new=False, roof=None):
        """A deck without what another one covers already."""
        g = ogr.CreateGeometryFromWkt('POLYGON((' + ','.join(f'{x} {y}' for x, y in ring + ring[:1]) + '))').Buffer(0)
        for k in known:
            g = g.Difference(k)
        for p in geo.polygons(g):
            pts = geo.points(p)
            if p.Area() > .5 and all(inside(*q) for q in pts):
                if sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(pts, pts[1:])) < 0:
                    pts.reverse()
                out.append({'k': 'pier', 'l': [dm(*q) for q in pts], 'h': round(high * 10), **({'new': 1} if new else {}), **({'r': dm(*roof[:3]) + [round(roof[3] * 1000)]} if roof else {})})
                known.append(p.Clone())

    for decks, high, new, roof in PIERS:
        for ring in decks:
            add(ring, high, new, roof if ring is decks[0] else None)
    for e in geo.osm('piers'):
        add(geo.line(e['geometry'])[:-1])
    drawn = known[:]
    for g, a in geo.bdot('OIOR_L'):
        for pts in geo.lines(g):
            if not any(g.Intersects(k) for k in drawn):
                add(strip(pts, .8))
    return out
