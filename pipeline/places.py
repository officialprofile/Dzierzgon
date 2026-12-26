"""Names: localities with their inhabitants from BDOT10k; hills, lakes, churches, manors and other sights from OpenStreetMap."""
import math, os, re
from osgeo import ogr
from config import RAW, CELL, W, H
from ways import inside
import geo

# Private firms and surgeries are left out; so is what is only a board with a map.
PUBLIC = {'townhall': 'urząd', 'community_centre': 'ośrodek kultury', 'fire_station': 'straż pożarna', 'school': 'szkoła', 'kindergarten': 'przedszkole', 'police': 'policja',
          'marketplace': 'targowisko', 'social_facility': 'opieka społeczna'}


def kind(t):
    name, place = t['name'], t.get('place')
    if place in ('village', 'town', 'hamlet', 'isolated_dwelling'):
        return 'village'
    if place in ('neighbourhood', 'suburb', 'locality'):
        return 'part'
    if t.get('natural') in ('peak', 'hill'):
        return 'hill'
    if t.get('natural') == 'water':
        return 'lake'
    if t.get('landuse') == 'cemetery' or t.get('amenity') == 'grave_yard':
        return 'cemetery'
    if t.get('amenity') == 'place_of_worship' and 'Królestwa' not in name or t.get('building') in ('chapel',) or name.startswith('Dawna kaplica'):
        return 'church'
    if t.get('tourism') == 'museum' or t.get('historic') in ('castle', 'palace', 'manor') or re.match('Pałac |Dwór|Dworek|Zamek ', name):
        return 'palace'
    if t.get('amenity') in PUBLIC or t.get('building') == 'school':
        return 'public'
    if t.get('leisure') in ('park', 'nature_reserve') or t.get('natural') in ('wood', 'wetland', 'valley'):
        return 'nature'
    if t.get('historic') or t.get('tourism') in ('attraction', 'artwork') or t.get('amenity') == 'fountain' or t.get('natural') == 'tree' or name in ('Żuławska Kolej Ogrodowa', 'Młyn wodny', 'Budynek poklasztorny'):
        return 'sight'
    if name.startswith(('Farma Wiatrowa', 'FW ')):
        return 'sight'
    return None


def places(ground):
    """[{n, k, x, y, e}] with t: what exactly it is, m: inhabitants, wp and wd: articles for fetch_wiki.py."""
    out, seen = [], []
    known = {}                                           # articles about villages are linked in OpenStreetMap
    for e in geo.osm('places'):
        t, c = e['tags'], e.get('center', e)
        if 'name' in t and 'lon' in c:
            known.setdefault(t['name'], []).append((geo.local([(c['lon'], c['lat'])])[0], t, e))

    def add(name, k, x, y, **more):
        if not (0 <= x < W * CELL and 0 <= y < H * CELL) or any(n == name and math.dist(q, (x, y)) < 600 or q == (x, y) for n, q in seen):
            return
        seen.append((name, (x, y)))
        name = name[0].upper() + name[1:].replace('\xa0', ' ')
        out.append({'n': name, 'k': k, 'x': round(x), 'y': round(y), 'e': round(float(ground(x, y)), 1), **{a: b for a, b in more.items() if b}})

    towns = sorted(geo.bdot('ADMS_P'), key=lambda q: -(q[1]['LICZBAMIESZKANCOW'] or 0))
    for g, a in towns:
        x, y, name = g.GetX(), g.GetY(), a['NAZWA']
        t = next((t for q, t, _ in known.get(name, []) if t.get('place') and math.dist(q, (x, y)) < 1500), {})
        add(name, 'village', x, y, t=a['RODZAJ'], m=round(a['LICZBAMIESZKANCOW'] or 0), wp=t.get('wikipedia'), wd=t.get('wikidata'))
    waters = [(g, a) for g, a in geo.bdot('PTWP_A') if a['RODZAJ'] == 'woda stojąca']
    for name, found in known.items():
        for (x, y), t, _ in sorted(found, key=lambda f: -len(f[1])):
            k = kind(t)
            if k == 'lake':
                # The official outline and name; without one the lake has grown over.
                at = ogr.CreateGeometryFromWkt(f'POINT({x} {y})')
                g, a = min(waters, key=lambda q: q[0].Distance(at))
                if g.Distance(at) < 60:
                    c, name = g.PointOnSurface(), a['NAZWA'] or name
                    x, y = c.GetX(), c.GetY()
                else:
                    k = 'nature'
            if k and len(name) > 2:
                add(name, k, x, y, t=PUBLIC.get(t.get('amenity')) or ('szkoła' if t.get('building') == 'school' else 'muzeum' if t.get('tourism') == 'museum' else ''), wp=t.get('wikipedia'), wd=t.get('wikidata'))
    for g, a in waters:
        if a['NAZWA']:
            c = g.PointOnSurface()
            add(a['NAZWA'], 'lake', c.GetX(), c.GetY())
    return out


def rivers():
    """Named watercourses as lines: [{n, p: [[x, y], ...]}]"""
    lines = {}
    for g, a in geo.bdot('SWRS_L'):
        if a.get('NAZWA'):
            for pts in geo.lines(g):
                if inside(pts):
                    lines.setdefault(a['NAZWA'], []).append([[round(x), round(y)] for x, y in pts[::4] + pts[-1:]])
    return [{'n': n, 'p': p} for n, parts in lines.items() for p in parts]


def border(coded, simplify):
    """The rings around the commune."""
    g = geo.shifted(ogr.CreateGeometryFromWkt(open(os.path.join(RAW, 'gmina.wkt')).read().split(';')[1]))
    return [coded(simplify(geo.points(p), 4)) for p in geo.polygons(g)]


def streets(coded, simplify):
    """Named streets: [{n, s: [steps, ...]}]"""
    lines = {}
    for g, a in geo.bdot('SKJZ_L'):
        if a.get('ULICANAZWA1'):
            name = ' '.join(filter(None, (a.get('ULICANAZWA2'), a['ULICANAZWA1'])))
            for pts in geo.lines(g):
                if inside(pts):
                    lines.setdefault(name, []).append(coded(simplify(pts, 1.5)))
    return [{'n': n, 's': s} for n, s in lines.items()]
