#!/usr/bin/env python3
"""Fetch names, marked trails, points of interest and house numbers from OpenStreetMap (Overpass, ODbL)."""
import os, subprocess, time
from config import RAW

BOX = '(53.805,19.180,54.015,19.445)'
QUERIES = {
    'places': f'''(
        nwr["place"]["name"]{BOX}; nwr["natural"]["name"]{BOX}; nwr["waterway"~"^(river|stream|canal|weir|dam)$"]["name"]{BOX};
        nwr["tourism"]{BOX}; nwr["historic"]{BOX}; nwr["amenity"]["name"]{BOX}; nwr["leisure"]["name"]{BOX}; nwr["building"]["name"]{BOX};
        nwr["man_made"]{BOX}; nwr["landuse"~"^(cemetery|quarry|military)$"]{BOX}; nwr["power"~"^(generator|plant|substation|tower)$"]{BOX};
        nwr["railway"]{BOX}; nwr["boundary"="protected_area"]{BOX}; nwr["leisure"="nature_reserve"]{BOX};
      ); out tags center;''',
    'trails': f'relation["route"~"^(hiking|foot|bicycle)$"]{BOX}; out geom;',
    'streets': f'way["highway"]["name"]{BOX}; out tags geom;',
    'buildings': f'(way["building"]["building"!="yes"]{BOX}; way["building"]["building:levels"]{BOX}; way["building"]["roof:shape"]{BOX};); out tags center;',
    'power': f'(way["power"~"^(line|minor_line)$"]{BOX};); out geom;',
}

if __name__ == '__main__':
    folder = os.path.join(RAW, 'osm')
    os.makedirs(folder, exist_ok=True)
    for name, q in QUERIES.items():
        path = os.path.join(folder, name + '.json')
        if os.path.exists(path):
            continue
        for attempt in range(10):
            rc = subprocess.run(['curl', '-sS', '--fail', '-m', '400', '-A', 'dzierzgon-pipeline/0.1', '-o', path + '.tmp',
                                 'https://overpass-api.de/api/interpreter', '--data-urlencode', f'data=[out:json][timeout:300];{q}']).returncode
            if rc == 0:
                os.rename(path + '.tmp', path)
                print(name, os.path.getsize(path), flush=True)
                break
            time.sleep(20 * (attempt + 1))
        else:
            raise SystemExit('Overpass failed for ' + name)
