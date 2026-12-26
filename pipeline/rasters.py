#!/usr/bin/env python3
"""Join the downloaded sheets into rasters over the grid: ground and surface at 1 m, the photo at 0.5 m and, inside the commune,
at 0.25 m in natural colours (fine) and with the near infrared in place of red (infra).

North is up here, as in every GeoTIFF; read() turns the rows round so that row 0 is the south, like everywhere else."""
import glob, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from osgeo import gdal
from config import RAW, CRS, X0, Y0, X1, Y1, LIFT
from fetch_gugik import PHOTO

gdal.UseExceptions()
SHAPES = os.path.join(RAW, 'work')


def compact(path):
    """Text grids are slow to read: once to GeoTIFF."""
    out = path[:-4] + '.tif'
    if not os.path.exists(out):
        gdal.Translate(out + '.tmp', path, format='GTiff', outputSRS=CRS, creationOptions=['COMPRESS=DEFLATE', 'PREDICTOR=3', 'TILED=YES'], outputType=gdal.GDT_Float32)
        os.rename(out + '.tmp', out)
    return out


def mosaic(name):
    out = os.path.join(SHAPES, name + '.tif')
    if os.path.exists(out):
        return
    with ProcessPoolExecutor(16) as pool:
        # Later sheets cover earlier ones: the newest year comes last.
        sheets = list(pool.map(compact, sorted(glob.glob(os.path.join(RAW, name, '*', '*.asc')), key=lambda p: p.split(os.sep)[-2])))
    gdal.Warp(out, sheets, format='GTiff', dstSRS=CRS, outputBounds=(X0, Y0, X1, Y1), xRes=1, yRes=1, resampleAlg='near', dstNodata=-9999,
              multithread=True, creationOptions=['COMPRESS=DEFLATE', 'PREDICTOR=3', 'TILED=YES', 'NUM_THREADS=8', 'BIGTIFF=YES'])
    print(name, len(sheets), 'sheets')


def photo():
    out = os.path.join(SHAPES, 'photo.vrt')
    parts = []
    for path in glob.glob(os.path.join(RAW, 'photo', '*.jpg')):
        x, y = map(int, os.path.basename(path)[:-4].split('_'))
        parts.append(gdal.Translate(path[:-4] + '.vrt', path, format='VRT', outputSRS=CRS, outputBounds=(x, y + PHOTO, x + PHOTO, y)).GetDescription())
    gdal.BuildVRT(out, parts, outputBounds=(X0, Y0, X1, Y1), resolution='user', xRes=.5, yRes=.5)


def sheets():
    for name, start in (('fine', 'rgb'), ('infra', 'cir')):
        gdal.BuildVRT(os.path.join(SHAPES, name + '.vrt'), sorted(glob.glob(os.path.join(RAW, 'photo25', start + '_*.tif'))), outputBounds=(X0, Y0, X1, Y1), resolution='user', xRes=.25, yRes=.25,
                      outputSRS=CRS, allowProjectionDifference=True)     # the same projection, written in two ways


def read(name, x0=0, y0=0, x1=None, y1=None):
    """Part of a raster, in metres from the grid origin; row 0 is the south. Heights are raised by LIFT.
    bright (cloud.py) has cells of half a metre."""
    ds = gdal.Open(os.path.join(SHAPES, name + ('.vrt' if name in ('photo', 'fine', 'infra') else '.tif')))
    k = round(1 / ds.GetGeoTransform()[1])
    x1, y1 = X1 - X0 if x1 is None else x1, Y1 - Y0 if y1 is None else y1
    a = ds.ReadAsArray(int(x0 * k), int(ds.RasterYSize - y1 * k), int((x1 - x0) * k), int((y1 - y0) * k))
    a = a[..., ::-1, :]
    return a if a.dtype == np.uint8 else np.where(a > -100, a + LIFT, np.nan).astype(np.float32)


if __name__ == '__main__':
    os.makedirs(SHAPES, exist_ok=True)
    photo()
    sheets()
    for name in ('nmt', 'nmpt'):
        mosaic(name)
