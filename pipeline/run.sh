#!/usr/bin/env bash
# Whole pipeline: download (resumable), build, describe, test.
# Heavy files go to $DZIERZGON_RAW (default raw/ in the project).
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-/usr/bin/python3}    # needs GDAL (osgeo), numpy, scipy, numba, contourpy, laspy with lazrs, and ffmpeg
$PY fetch_gugik.py
$PY fetch_land.py
$PY fetch_osm.py
$PY rasters.py
$PY cloud.py
$PY build.py
$PY fetch_wiki.py
$PY voices.py
cd .. && npm test
