"""Area, grid and paths shared by the pipeline scripts."""
import os

RAW = os.environ.get('DZIERZGON_RAW', os.path.join(os.path.dirname(__file__), '..', 'raw'))
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')

# The commune of Dzierzgon with about 1.7 km on every side.
TERYT = '221601_3'
COUNTIES = ('2216', '2209', '2804')

# Working grid: EPSG:2180 (metres), 2.5 m cells, chunks of 256 x 256 cells.
CRS = 'EPSG:2180'
CELL = 2.5
CHUNK = 256
# South-west corner. The points of the 1 m models lie at whole metres: half a metre off, they are the middles of cells.
X0, Y0 = 512_039.5, 664_759.5
NX, NY = 26, 34                    # chunks east, north
COARSE = 4                         # the overview has every 4th node (10 m)
W, H = NX * CHUNK, NY * CHUNK      # cells
# The fens lie below the sea: all heights are raised by this many metres, so that the app never meets a negative one.
LIFT = 10
X1, Y1 = X0 + W * CELL, Y0 + H * CELL
