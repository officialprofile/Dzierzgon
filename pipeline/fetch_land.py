#!/usr/bin/env python3
"""Fetch what grows on the land: the crops that farmers have declared (ARiMR, GSA) and the stands of the state
forests (Forest Data Bank, BDL). Asked for year by year: YEAR is the newest season with declarations."""
import json, os
from urllib.parse import urlencode
from config import RAW, X0, Y0, X1, Y1
from fetch_gugik import curl

YEAR = 2026
FORESTS = ('Gdańsk', 'Olsztyn')          # regional directorates that have forests here


def features(service, layer, name):
    q = dict(service='WFS', version='2.0.0', request='GetFeature', typeNames=layer, srsName='EPSG:2180', count=50000, outputFormat='application/json',
             bbox=f'{Y0:.0f},{X0:.0f},{Y1:.0f},{X1:.0f},urn:ogc:def:crs:EPSG::2180')
    path = curl(service + '?' + urlencode(q), os.path.join(RAW, 'land', name + '.json'))
    print(name, len(json.load(open(path))['features']))


if __name__ == '__main__':
    features(f'https://geoportal-w2.arimr.gov.pl/geoserver/gsa_public/uprawy_{YEAR}/wfs', f'gsa_public:uprawy_rolne_{YEAR}', 'crops')
    for r in FORESTS:
        features('https://wfs.bdl.lasy.gov.pl/geoserver/BDL/ows', f'BDL:RDLP_{r}_wydzielenia', 'forest_' + r)
