#!/usr/bin/env python3
"""The land around the grid, 64 km across, for the view into the distance: Copernicus DEM GLO-30 and ESA WorldCover 2021."""
import gzip, os
import numpy as np
from osgeo import gdal
from scipy import ndimage
from config import RAW, OUT, CRS, X0, Y0, X1, Y1

gdal.UseExceptions()
STEP, N = 160, 401
LEFT, FOOT = round((X0 + X1) / 2 - STEP * (N - 1) / 2), round((Y0 + Y1) / 2 - STEP * (N - 1) / 2)
DEM = '/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif'
TILES = [DEM.format(f'Copernicus_DSM_COG_10_N{a}_00_E{b:03}_00_DEM') for a in (53, 54) for b in (18, 19)]
COVER = [f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{t}_Map.tif' for t in ('N51E018', 'N54E018')]
# WorldCover -> kinds of the far land: 0 fields, 1 forest, 2 grass, 3 town, 4 water, 5 marsh
FAR = {10: 1, 20: 2, 30: 2, 40: 0, 50: 3, 60: 0, 70: 0, 80: 4, 90: 5, 95: 5, 100: 5}


def fetched(name, sources, step, how, kind):
    path = os.path.join(RAW, 'work', name + '.tif')
    if not os.path.exists(path):
        half = step / 2
        gdal.Warp(path + '.tmp', sources, format='GTiff', dstSRS=CRS, xRes=step, yRes=step, resampleAlg=how, outputType=kind, multithread=True,
                  outputBounds=(LEFT - half, FOOT - half, LEFT + STEP * (N - 1) + half, FOOT + STEP * (N - 1) + half))
        os.rename(path + '.tmp', path)
    return gdal.Open(path).ReadAsArray()[::-1]          # row 0 = south


def horizon(ground=None):
    """horizon.gz: heights in decimetres above -100 m (uint16), then kinds. ground: the fine model, to bring both to one level."""
    height = fetched('far_height', TILES, STEP, 'average', gdal.GDT_Float32)
    cover = fetched('far_cover', COVER, STEP, 'mode', gdal.GDT_Byte)
    kind = np.vectorize(lambda v: FAR.get(v, 4))(cover).astype(np.uint8)
    if ground is not None:
        at = lambda n, low: np.round((low + STEP * np.arange(N)) / 2.5).astype(int)
        i, j = at(N, LEFT - X0), at(N, FOOT - Y0)
        a, b = (i >= 0) & (i < ground.shape[1]), (j >= 0) & (j < ground.shape[0])
        d = (height[np.ix_(b, a)] - ground[np.ix_(j[b], i[a])])[kind[np.ix_(b, a)] == 0]
        print(f'far land lies {np.median(d):+.2f} m from the near one')
        height = height - np.median(d)
    # The far model has the tops of trees; the woods stand on the ground there too, so they go down by the usual height of a tree.
    height = np.where(kind == 1, np.minimum(height, ndimage.minimum_filter(height, 5) + 12), height)
    data = np.clip(np.round((height + 100) * 10), 0, 65535).astype('<u2').tobytes() + kind.tobytes()
    with open(os.path.join(OUT, 'horizon.gz'), 'wb') as f:
        f.write(gzip.compress(data, 9, mtime=0))
    return {'x': LEFT - X0, 'n': FOOT - Y0, 'step': STEP, 'count': N}


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    print(horizon())
