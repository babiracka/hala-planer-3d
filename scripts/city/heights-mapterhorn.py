"""
The squares of GUGiK's height model (heights.mjs) from Mapterhorn, a mirror of open height models, for when the
server of GUGiK cannot be reached. Same files, same names: the rest of the scripts cannot tell the difference.

  pip install numpy pillow pyproj
  python3 scripts/city/heights-mapterhorn.py nmt-folder 5 317_338 317_343 ...      (squares {northing km}_{easting km})
  python3 scripts/city/heights-mapterhorn.py far-folder 50 ...                     (for far-terrain.mjs)

In Poland its tiles are made of the 1 m model of GUGiK (open data), so the credit stays the same.
"""
import io, math, os, struct, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import numpy as np
from PIL import Image
from pyproj import Transformer

out, step, squares = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ZOOM = 14 if step <= 5 else 11
PX, SIDE = 512, 5000
os.makedirs(out, exist_ok=True)
cache = os.path.join(out, 'tiles')
os.makedirs(cache, exist_ok=True)
to_lonlat = Transformer.from_crs(2180, 4326, always_xy=True)


@lru_cache(maxsize=48)
def tile(x, y):
    path = os.path.join(cache, f'{ZOOM}_{x}_{y}.webp')
    if not os.path.exists(path):
        # curl knows the proxy and the certificates of the system
        subprocess.run(['curl', '-sSf', '--retry', '4', '--retry-all-errors', '-m', '60', '-o', path + '.part', f'https://tiles.mapterhorn.com/{ZOOM}/{x}/{y}.webp'], check=True)
        os.replace(path + '.part', path)
    a = np.asarray(Image.open(path).convert('RGB'), dtype=np.float64)
    return (a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768).astype(np.float32)


def grid(name):
    n0, e0 = (int(v) * 1000 for v in name.split('_'))
    n = SIDE // step
    e = e0 + (np.arange(n) + 0.5) * step
    north = n0 + SIDE - (np.arange(n) + 0.5) * step
    lon, lat = to_lonlat.transform(*np.meshgrid(e, north))
    size = PX * 2 ** ZOOM
    u = (lon + 180) / 360 * size - 0.5
    v = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * size - 0.5
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    tx0, tx1, ty0, ty1 = i.min() // PX, (i.max() + 1) // PX, j.min() // PX, (j.max() + 1) // PX
    with ThreadPoolExecutor(6) as pool:
        parts = list(pool.map(lambda t: tile(*t), [(x, y) for y in range(ty0, ty1 + 1) for x in range(tx0, tx1 + 1)]))
    w = tx1 - tx0 + 1
    src = np.block([[parts[r * w + c] for c in range(w)] for r in range(ty1 - ty0 + 1)])
    i, j, fu, fv = i - tx0 * PX, j - ty0 * PX, u - np.floor(u), v - np.floor(v)
    h = (src[j, i] * (1 - fu) + src[j, i + 1] * fu) * (1 - fv) + (src[j + 1, i] * (1 - fu) + src[j + 1, i + 1] * fu) * fv
    write(os.path.join(out, f'{name}.tif'), h.astype('<f4'), e0, n0 + SIDE)
    print(name, f'{h.min():.1f}..{h.max():.1f} m', flush=True)


def write(path, h, east, north):
    """The one layout loadTerrain reads: one strip, float32, not compressed"""
    n = h.shape[0]
    tags = [(256, 3, 1, n), (257, 3, 1, n), (258, 3, 1, 32), (259, 3, 1, 1), (262, 3, 1, 1), (273, 4, 1, None), (277, 3, 1, 1),
            (278, 3, 1, n), (279, 4, 1, n * n * 4), (339, 3, 1, 3), (33550, 12, 3, None), (33922, 12, 6, None)]
    extra = 8 + 2 + len(tags) * 12 + 4
    at = {33550: extra, 33922: extra + 24, 273: extra + 72}
    head = b'II*\0' + struct.pack('<I', 8) + struct.pack('<H', len(tags))
    for tag, kind, count, value in tags:
        head += struct.pack('<HHI', tag, kind, count) + (struct.pack('<HH', value, 0) if kind == 3 else struct.pack('<I', at.get(tag, value)))
    head += struct.pack('<I', 0) + struct.pack('<3d', step, step, 0) + struct.pack('<6d', 0, 0, 0, east, north, 0)
    with open(path, 'wb') as f:
        f.write(head + h.tobytes())


for s in squares:
    if not os.path.exists(os.path.join(out, f'{s}.tif')):
        grid(s)
