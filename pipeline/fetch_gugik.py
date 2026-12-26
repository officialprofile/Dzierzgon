#!/usr/bin/env python3
"""Fetch the official data (GUGiK): terrain and surface models and the points of the laser scanning, the orthophoto, the
topographic database BDOT10k, the buildings of the land register and the border of the commune. Resumable: what is there already
is not asked for again. Inside the commune about 15 GB, from a server that gives 0.2 MB/s to a connection: some hours."""
import math, os, re, subprocess, zipfile
from concurrent.futures import ThreadPoolExecutor
from osgeo import ogr
from config import RAW, TERYT, COUNTIES, X0, Y0, X1, Y1

SERVICE = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/{}/WFS/Skorowidze'
# folder: [(service, layer, what the sheet has to be)], the best first; the later ones fill what is missing at the edges.
LASER = {'char_przestrz': '1.00 m', 'zrodlo_danych': 'Skaning laserowy', 'format': 'ARC/INFO ASCII GRID'}
PAIRS = {**LASER, 'zrodlo_danych': 'Zdj. lotnicze'}      # from pairs of aerial photos, less exact
SHEETS = {
    'nmt': [('NumerycznyModelTerenuEVRF2007', 'SkorowidzNMT2022', LASER), ('NumerycznyModelTerenuEVRF2007', 'SkorowidzNMT2019', LASER), ('NumerycznyModelTerenuEVRF2007', 'SkorowidzNMT2022', PAIRS)],
    'nmpt': [('NumerycznyModelPokryciaTerenuEVRF2007', 'SkorowidzNMPT2022', LASER), ('NumerycznyModelPokryciaTerenuEVRF2007', 'SkorowidzNMPT2019', LASER), ('NumerycznyModelPokryciaTerenuEVRF2007', 'SkorowidzNMPT2022', PAIRS)],
}
PHOTO = 1024
REGISTER = 2720                                          # metres; a square of the land register holds less than 1000 buildings


def curl(url, path, *more):
    if os.path.exists(path):
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['curl', '-sSL', '--fail', '--retry', '12', '--retry-all-errors', '--retry-delay', '3', '-m', '3000',
                    '-A', 'Mozilla/5.0', '-o', path + '.tmp', *more, url], check=True)
    os.rename(path + '.tmp', path)
    print(path, os.path.getsize(path), flush=True)
    return path


def listed(service, layer):
    """(description, corners as south, west, north, east) of every sheet over the grid."""
    text = open(curl(SERVICE.format(service) + f'?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=gugik:{layer}&COUNT=5000'
                f'&SRSNAME=urn:ogc:def:crs:EPSG::2180&BBOX={Y0:.0f},{X0:.0f},{Y1:.0f},{X1:.0f},urn:ogc:def:crs:EPSG::2180',
                os.path.join(RAW, 'index', f'{layer}.xml'))).read()
    for part in re.split(r'<(?:wfs:)?member>', text)[1:]:
        corners = [float(v) for k in ('lowerCorner', 'upperCorner') for v in re.search(k + r'>([^<]*)', part)[1].split()]
        yield dict(re.findall(r'<gugik:(\w+)>([^<]*)</gugik:\1>', part)), corners


def commune():
    """The points of the laser scan and the photo at 25 cm, in natural colours and in the infrared, of the commune."""
    border = curl(f'https://uldk.gugik.gov.pl/?request=GetCommuneById&id={TERYT}&result=geom_wkt', os.path.join(RAW, 'gmina.wkt'))
    border = ogr.CreateGeometryFromWkt(next(l for l in open(border) if 'POLYGON' in l).split(';')[-1])
    inside = lambda s, w, n, e: border.Intersects(ogr.CreateGeometryFromWkt(f'POLYGON(({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))'))
    for a, corners in listed('DanePomiaroweLidarEVRF2007', 'SkorowidzDanychPomiarowychLIDAR2022'):
        if inside(*corners):
            yield a['url_do_pobrania'], os.path.join(RAW, 'laz', os.path.basename(a['url_do_pobrania']))
    for a, corners in listed('ORTO', 'SkorowidzOrtofomapy2025'):
        if inside(*corners):
            yield a['url_do_pobrania'], os.path.join(RAW, 'photo25', ('cir_' if a['kolor'] == 'CIR' else 'rgb_') + a['godlo'] + '.tif')


def register():
    base = ('https://mapy.geoportal.gov.pl/wss/service/PZGIK/EGIB/WFS/UslugaZbiorcza?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature'
            '&SRSNAME=urn:ogc:def:crs:EPSG::2180&TYPENAMES=ms:budynki&COUNT=1000')
    for x in range(int(X0), int(X1), REGISTER):
        for y in range(int(Y0), int(Y1), REGISTER):
            yield f'{base}&BBOX={y},{x},{y + REGISTER},{x + REGISTER},urn:ogc:def:crs:EPSG::2180', os.path.join(RAW, 'egib', f'{x}_{y}.xml')


def sheets(folder):
    """{sheet: (url, year)}: the best one of every sheet over the grid."""
    out = {}
    for service, layer, wanted in SHEETS[folder]:
        for a, _ in listed(service, layer):
            if all(a.get(k) == v for k, v in wanted.items()):
                out.setdefault(a['godlo'], (a['url_do_pobrania'], a['akt_rok']))
    return out


def main():
    jobs = [(url, os.path.join(RAW, folder, year, os.path.basename(url))) for folder in SHEETS for url, year in sheets(folder).values()]
    jobs += [(f'https://opendata.geoportal.gov.pl/bdot10k/schemat2021/GPKG/{c[:2]}/{c}_GPKG.zip', os.path.join(RAW, 'bdot', c + '.zip')) for c in COUNTIES]
    jobs += [*register(), *commune()]
    # The newest orthophoto (flown in 2025) at half a metre, in squares of 1024 m.
    photo = ('https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolutionTime?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Raster'
             '&STYLES=&CRS=EPSG:2180&WIDTH=2048&HEIGHT=2048&FORMAT=image/jpeg&TIME=2026-11-01T00:00:00.000Z')
    jobs = [(f'{photo}&BBOX={y},{x},{y + PHOTO},{x + PHOTO}', os.path.join(RAW, 'photo', f'{x}_{y}.jpg'))
            for x in range(math.ceil(X0), int(X1), PHOTO) for y in range(math.ceil(Y0), int(Y1), PHOTO)] + jobs
    print(len(jobs), 'files', flush=True)
    with ThreadPoolExecutor(10) as pool:
        list(pool.map(lambda j: curl(*j), jobs))
    for c in COUNTIES:
        with zipfile.ZipFile(os.path.join(RAW, 'bdot', c + '.zip')) as z:
            for name in z.namelist():
                path = os.path.join(RAW, 'bdot', c, os.path.basename(name).split('__')[-1])
                if name.endswith('.gpkg') and not os.path.exists(path):
                    os.makedirs(os.path.dirname(path), exist_ok=True)
                    open(path, 'wb').write(z.read(name))


if __name__ == '__main__':
    main()
