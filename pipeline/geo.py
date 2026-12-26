"""Shapes from the official databases and from OpenStreetMap, in metres from the grid origin."""
import glob, json, os, re
from osgeo import ogr, osr
from config import RAW, COUNTIES, X0, Y0, W, H, CELL

ogr.UseExceptions()
osr.UseExceptions()
_wgs, _grid = osr.SpatialReference(), osr.SpatialReference()
_wgs.ImportFromEPSG(4326)
_grid.ImportFromEPSG(2180)
for s in (_wgs, _grid):
    s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
_to_grid = osr.CoordinateTransformation(_wgs, _grid)
WIDE, DEEP = W * CELL, H * CELL


def shifted(g):
    """The geometry moved to the grid origin, flat."""
    g = g.Clone()
    g.FlattenTo2D()
    parts = [g]
    while parts:
        p = parts.pop()
        n = p.GetGeometryCount()
        parts += [p.GetGeometryRef(i) for i in range(n)]
        if not n:
            for i in range(p.GetPointCount()):
                p.SetPoint_2D(i, p.GetX(i) - X0, p.GetY(i) - Y0)
    return g


def bdot(name):
    """[(geometry, attributes)] of one class of the topographic database, each object once."""
    out, seen = [], set()
    for county in COUNTIES:
        path = os.path.join(RAW, 'bdot', county, f'OT_{name}.gpkg')
        if not os.path.exists(path):
            continue
        source = ogr.Open(path)
        layer = source.GetLayer(0)
        layer.SetSpatialFilterRect(X0, Y0, X0 + WIDE, Y0 + DEEP)
        for f in layer:
            a = {k.upper(): v for k, v in f.items().items()}
            if f.GetGeometryRef() is not None and a.get('LOKALNYID') not in seen:
                seen.add(a.get('LOKALNYID'))
                out.append((shifted(f.GetGeometryRef().GetLinearGeometry()), a))
    return out


def register():
    """Buildings of the land register (EGiB) that the topographic database does not have: mostly sheds and garages, and new houses."""
    known, out, seen = {}, [], set()
    squares = lambda g: [(i, j) for x0, x1, y0, y1 in [g.GetEnvelope()] for i in range(int(x0 // 50), int(x1 // 50) + 1) for j in range(int(y0 // 50), int(y1 // 50) + 1)]
    for g, _ in bdot('BUBD_A'):
        for q in squares(g):
            known.setdefault(q, []).append(g)
    for path in sorted(glob.glob(os.path.join(RAW, 'egib', '*.xml'))):
        for part in open(path).read().split('<wfs:member>')[1:]:
            a, ring = dict(re.findall(r'<ms:(\w+)>([^<]*)</ms:\1>', part)), re.search(r'<gml:posList[^>]*>([^<]*)', part)
            if not ring or a['ID_BUDYNKU'] in seen:
                continue
            seen.add(a['ID_BUDYNKU'])
            v = [float(c) for c in ring[1].split()]
            g = shifted(ogr.CreateGeometryFromWkt('POLYGON((' + ','.join(f'{x} {y}' for y, x in zip(v[::2], v[1::2])) + '))'))
            g = g if g.IsValid() else g.Buffer(0)
            if not any(g.Intersects(o) and g.Intersection(o).Area() > 1 for o in {id(o): o for q in squares(g) for o in known.get(q, [])}.values()):
                out.append((g, a))
    return out


def features(name):
    """[(geometry, attributes)] of a downloaded GeoJSON in the coordinates of the grid (raw/land)."""
    out = []
    for f in json.load(open(os.path.join(RAW, 'land', name + '.json')))['features']:
        if f['geometry']:
            g = shifted(ogr.CreateGeometryFromJson(json.dumps(f['geometry'])))
            out.append((g if g.IsValid() else g.MakeValid(), f['properties']))
    return out


def osm(name):
    return json.load(open(os.path.join(RAW, 'osm', name + '.json')))['elements']


def local(points):
    """[(lon, lat)] -> [(east, north)]"""
    return [(x - X0, y - Y0) for x, y, _ in _to_grid.TransformPoints(points)] if points else []


def line(geometry):
    return local([(p['lon'], p['lat']) for p in geometry if p])


def polygons(g):
    """Every polygon in a geometry."""
    if ogr.GT_Flatten(g.GetGeometryType()) == ogr.wkbPolygon:
        return [g]
    return [p for i in range(g.GetGeometryCount()) for p in polygons(g.GetGeometryRef(i))]


def points(g):
    """Points of a line, or of the outer ring of a polygon."""
    if ogr.GT_Flatten(g.GetGeometryType()) == ogr.wkbPolygon:
        g = g.GetGeometryRef(0)
    return [(g.GetX(i), g.GetY(i)) for i in range(g.GetPointCount())]


def lines(g):
    """Every line in a geometry, as points."""
    if ogr.GT_Flatten(g.GetGeometryType()) == ogr.wkbLineString:
        return [points(g)]
    return [p for i in range(g.GetGeometryCount()) for p in lines(g.GetGeometryRef(i))]
