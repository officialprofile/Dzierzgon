#!/usr/bin/env python3
"""The raw points of the laser scan: those on roofs, sorted so that a building finds its own quickly, and how brightly
the ground reflects the laser (asphalt is dark, grass is bright, shadows do not matter)."""
import glob, math, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from osgeo import gdal
from config import RAW, CRS, X0, Y0, W, H, CELL, LIFT
import geo

WORK = os.path.join(RAW, 'work')
SQUARE = 20                                              # metres; roof points are filed by squares of this size
GROUND, ROOF = 2, 6
FINE = 2                                                 # cells of the ground in a metre
ACROSS, DEEP = round(W * CELL), round(H * CELL)
gdal.UseExceptions()


def sheet(path):
    """(points on roofs, [cells, sum of the brightness, number of points] of the ground at half a metre), kept beside the sheet."""
    out = path[:-4] + '.npz'
    if not os.path.exists(out):
        import laspy
        a = laspy.read(path)
        x, y, z, c = np.asarray(a.x) - X0, np.asarray(a.y) - Y0, np.asarray(a.z) + LIFT, np.asarray(a.classification)
        ok = (x > 0) & (y > 0) & (x < ACROSS) & (y < DEEP) & ~np.asarray(a.withheld).astype(bool)
        # An echo split by a crown or the edge of a roof is too weak to tell anything about the ground.
        roof, floor = ok & (c == ROOF), ok & (c == GROUND) & (np.asarray(a.number_of_returns) == 1)
        cell = (y[floor] * FINE).astype(int) * ACROSS * FINE + (x[floor] * FINE).astype(int)
        cells, where = np.unique(cell, return_inverse=True)
        bright = np.bincount(where, np.asarray(a.intensity)[floor].astype(float))
        np.savez(out + '.tmp.npz', roof=np.stack([x[roof], y[roof], z[roof]], 1).astype(np.float32), cells=cells.astype(np.int64), bright=bright.astype(np.float32), count=np.bincount(where).astype(np.uint16))
        os.rename(out + '.tmp.npz', out)
    return out


def seen():
    """All points on roofs and on decks of bridges."""
    return np.concatenate([np.load(p)['roof'] for p in sorted(glob.glob(os.path.join(RAW, 'laz', '*.npz')))])


def main():
    with ProcessPoolExecutor(12) as pool:
        sheets = [np.load(p) for p in pool.map(sheet, sorted(glob.glob(os.path.join(RAW, 'laz', '*.laz'))))]
    roof = np.concatenate([s['roof'] for s in sheets])
    # Masts and tall chimneys are drawn on their own (marks.py).
    for g, a in geo.bdot('BUWT_P'):
        if a['RODZAJ'] != 'turbina wiatrowa':
            roof = roof[(abs(roof[:, 0] - g.GetX()) > 3.5) | (abs(roof[:, 1] - g.GetY()) > 3.5)]
    # The scan takes the deck of a bridge for a roof.
    for g, a in geo.bdot('BUIN_L'):
        for pts in geo.lines(g):
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                l = math.dist((ax, ay), (bx, by)) or 1
                u, v = (bx - ax) / l, (by - ay) / l
                dx, dy = roof[:, 0] - ax, roof[:, 1] - ay
                along, side = dx * u + dy * v, dy * u - dx * v
                roof = roof[(along < -4) | (along > l + 4) | (abs(side) > (a['SZEROKOSC'] or 3) / 2 + 2.5)]
    square = (roof[:, 1] // SQUARE).astype(int) * (ACROSS // SQUARE) + (roof[:, 0] // SQUARE).astype(int)
    order = np.argsort(square, kind='stable')
    np.save(os.path.join(WORK, 'roof.npy'), roof[order])
    np.save(os.path.join(WORK, 'roof_from.npy'), np.searchsorted(square[order], np.arange(ACROSS // SQUARE * (DEEP // SQUARE) + 1)))
    size = ACROSS * DEEP * FINE * FINE
    total, count = np.zeros(size, np.float32), np.zeros(size, np.float32)
    for s in sheets:
        total[s['cells']] += s['bright']
        count[s['cells']] += s['count']
    bright = np.where(count > 0, total / np.maximum(count, 1), 0).reshape(DEEP * FINE, ACROSS * FINE)[::-1] / 256
    ds = gdal.GetDriverByName('GTiff').Create(os.path.join(WORK, 'bright.tif'), ACROSS * FINE, DEEP * FINE, 1, gdal.GDT_Byte, ['COMPRESS=DEFLATE', 'TILED=YES', 'NUM_THREADS=8'])
    ds.SetGeoTransform((X0, 1 / FINE, 0, Y0 + DEEP, 0, -1 / FINE))
    ds.GetRasterBand(1).WriteArray(bright.astype(np.uint8))
    print(len(sheets), 'sheets,', len(roof), 'points on roofs')


_roof = None


def roofs(x0, y0, x1, y1):
    """Points on roofs inside a rectangle: x, y, z in metres from the grid origin."""
    global _roof
    if _roof is None:
        _roof = np.load(os.path.join(WORK, 'roof.npy'), mmap_mode='r'), np.load(os.path.join(WORK, 'roof_from.npy'))
    points, start = _roof
    wide, parts = ACROSS // SQUARE, []
    for j in range(max(0, int(y0 // SQUARE)), min(DEEP // SQUARE - 1, int(y1 // SQUARE)) + 1):
        i0, i1 = max(0, int(x0 // SQUARE)), min(wide - 1, int(x1 // SQUARE))
        parts.append(points[start[j * wide + i0]:start[j * wide + i1 + 1]])
    p = np.concatenate(parts) if parts else np.empty((0, 3), np.float32)
    return p[(p[:, 0] >= x0) & (p[:, 0] < x1) & (p[:, 1] >= y0) & (p[:, 1] < y1)]


if __name__ == '__main__':
    main()
