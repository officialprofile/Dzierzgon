"""Things that stand in the open: wind turbines, pylons and poles with their wires, masts, chimneys, water towers,
crosses and shrines, monuments, wells, bus stops, piers, tanks and hives."""
import math
import numpy as np
from scipy.spatial import cKDTree
from config import W, H, CELL
import geo

TOWERS = {'turbina wiatrowa': ('turbine', 118), 'słup energetyczny': ('pylon', 28), 'komin': ('chimney', 22), 'maszt lub wieża telekomunikacyjna': ('mast', 45), 'wieża ciśnień': ('watertower', 24), 'maszt': ('mast', 18)}
THINGS = {'figura, kapliczka lub krzyż': ('cross', 3.2), 'pomnik': ('stone', 2.2), 'fontanna': ('fountain', 1.2)}
WIRE = {'linia elektroenergetyczna wysokiego napięcia': 110, 'linia elektroenergetyczna najwyższego napięcia': 220, 'linia elektroenergetyczna średniego napięcia': 15, 'linia elektroenergetyczna niskiego napięcia': 1}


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
    for g, a in geo.bdot('OIOR_L'):
        for pts in geo.lines(g):
            if all(inside(*p) for p in pts):
                out.append({'k': 'pier', 'l': [dm(*p) for p in pts]})
    return out
