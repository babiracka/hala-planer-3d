"""
Trees, fields and meadows seen from space -> public/green/{i}_{j}.bin, squares of 2 km (format: src/city/greenery.ts).

  pip install numpy scipy rasterio shapely scikit-image
  python3 scripts/city/build-greenery.py public/green [i_j ...]        (squares of 2 km; none = all that have tiles)

Nothing has to be downloaded first: only the parts needed are read straight from open buckets on AWS.
 - every tree: peaks of the canopy height model of Meta and WRI, 1 m a pixel (CHM v2, CC BY 4.0);
 - needles or leaves: what is still green in March on Sentinel-2;
 - fields and what grows on them: four passes of Sentinel-2 in 2025. Rape flowers in late April, corn is bare earth
   until May, cereals are stubble by August, grass is green all along (contains modified Copernicus Sentinel data 2025);
 - what is a field or a meadow at all: ESA WorldCover 2021 (CC BY 4.0).
Finished squares are skipped, so it can be stopped and run again.
"""
import glob
import gzip
import json
import math
import os
import re
import struct
import sys
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='6', GDAL_HTTP_RETRY_DELAY='2', GDAL_CACHEMAX='2000', VSI_CACHE='TRUE')
import numpy as np
import rasterio
import shapely
from affine import Affine
from rasterio.features import shapes
from rasterio.warp import Resampling, reproject, transform
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from skimage.segmentation import felzenszwalb

SIDE, TILE = 2000, 500
# The axes of the hall, as in src/city/geo.ts
CRS = rasterio.CRS.from_proj4('+proj=tmerc +lat_0=51.02976 +lon_0=17.069983 +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m')
COS, SIN, OFF_X, OFF_Z = math.cos(math.radians(-2.70664)), math.sin(math.radians(-2.70664)), 6.54, 5.27
S3 = '/vsicurl/https://{}.amazonaws.com/{}'
CHM = S3.format('dataforgood-fb-data.s3', 'forests/v2/global/dinov3_global_chm_v2_ml3/chm/{}.tif')
COVER = S3.format('esa-worldcover.s3.eu-central-1', 'v200/2021/map/ESA_WorldCover_10m_2021_v200_N{:02d}E{:03d}_Map.tif')
PASSES = {'mar': ('2025-03-05', '2025-03-29'), 'apr': ('2025-04-20', '2025-05-14'), 'jun': ('2025-06-08', '2025-07-06'), 'aug': ('2025-08-10', '2025-08-17')}

# Kinds of fields: CROP in src/city/greenery.ts
CEREAL, RAPE, CORN, MEADOW = 1, 2, 3, 4
LOOK = {CEREAL: (168, 153, 92), RAPE: (190, 176, 48), CORN: (98, 116, 56), MEADOW: (112, 126, 70)}


def to_earth(x, z):
    """Hall -> metres east and north of it"""
    a, b = x - OFF_X, z - OFF_Z
    return -(-SIN * a + COS * b), -(COS * a + SIN * b)


def frame(x0, z0, step):
    """Pixels (column = z, row = x) of the hall's axes -> metres east and north"""
    e0, n0 = to_earth(x0, z0)
    (ea, na), (eb, nb) = to_earth(x0, z0 + step), to_earth(x0 + step, z0)
    return Affine(ea - e0, eb - e0, e0, na - n0, nb - n0, n0)


local = threading.local()


def source(path):
    """Files stay open, one set per thread. None = there is no such file"""
    files = local.__dict__.setdefault('files', {})
    if path not in files:
        try:
            files[path] = rasterio.open(path)
        except rasterio.errors.RasterioIOError as e:
            if '404' not in str(e) and 'not recognized' not in str(e) and 'does not exist' not in str(e):
                raise
            files[path] = None
    return files[path]


def read(paths, x0, z0, step, n, how=Resampling.bilinear, nodata=None):
    """The ground from x0, z0 on, n x n; the later files fill what the earlier ones leave open (nodata)"""
    out = np.full((n, n), 0 if nodata is None else nodata, np.float32)
    for p in paths:
        src = source(p)
        if src is None:
            continue
        part = np.full((n, n), -1, np.float32)
        reproject(rasterio.band(src, 1), part, dst_transform=frame(x0, z0, step), dst_crs=CRS, src_nodata=nodata, dst_nodata=-1, resampling=how, init_dest_nodata=True)
        out = np.where((out == (0 if nodata is None else nodata)) & (part > 0), part, out)
        if nodata is not None and (out != nodata).all():
            break
    return out


def corners(x0, z0, size):
    e, n = zip(*(to_earth(x0 + a * size, z0 + b * size) for a in (0, 1) for b in (0, 1)))
    return transform(CRS, 4326, e, n)


def quadkeys(lons, lats, zoom=10):
    def key(lon, lat):
        la = math.radians(lat)
        x, y = int((lon + 180) / 360 * 2**zoom), int((1 - math.asinh(math.tan(la)) / math.pi) / 2 * 2**zoom)
        return ''.join(str((x >> k & 1) + 2 * (y >> k & 1)) for k in range(zoom - 1, -1, -1))
    return sorted({key(a, b) for a, b in zip(lons, lats)})


def find_scenes(box):
    out = {}
    for name, (a, b) in PASSES.items():
        body = {'collections': ['sentinel-2-l2a'], 'bbox': box, 'datetime': f'{a}T00:00:00Z/{b}T23:59:59Z', 'limit': 250, 'query': {'eo:cloud_cover': {'lt': {'apr': 40, 'jun': 20}.get(name, 7)}}}
        req = urllib.request.Request('https://earth-search.aws.element84.com/v1/search', json.dumps(body).encode(), {'Content-Type': 'application/json'})
        found = json.load(urllib.request.urlopen(req, timeout=60))['features']
        found.sort(key=lambda f: f['properties']['eo:cloud_cover'])
        out[name] = [(shapely.geometry.shape(f['geometry']), {k: '/vsicurl/' + f['assets'][k]['href'] for k in ('red', 'nir', 'green', 'blue')}) for f in found]
    return out


def find_trees(x0, z0, keys, needles):
    """Peaks of the canopy -> 1000 x 1000 cells of 2 m: 0 or the height (m), +128 with needles"""
    pad = 12
    h = read([CHM.format(k) for k in keys], x0 - pad, z0 - pad, 1, SIDE + 2 * pad)
    # Whole metres make flat tops: a little noise, always the same, leaves one peak on each
    soft = nd.gaussian_filter(h, 0.9) + np.random.default_rng(7).random(h.shape, np.float32) * 0.02
    peak = np.zeros(h.shape, bool)
    # Taller trees have wider crowns: a wider circle with only one peak in it
    for lo, hi, r in ((3, 8, 2), (8, 16, 3), (16, 99, 4)):
        y, x = np.ogrid[-r:r + 1, -r:r + 1]
        top = nd.maximum_filter(soft, footprint=x * x + y * y <= r * r + 1)
        peak |= (soft >= top) & (soft > lo * 0.8) & (h >= lo) & (h < hi)
    # Crowns that grew together have no peaks of their own: no gaps of more than 7 m or so under a closed canopy
    dice = np.random.default_rng(11)
    gap = 7
    grid = np.arange(0, h.shape[0] - gap, gap)
    a, b = (np.clip(g + dice.integers(0, 5, g.shape), 0, h.shape[0] - 1) for g in np.meshgrid(grid, grid, indexing='ij'))
    bare = (h[a, b] >= 5) & (nd.distance_transform_edt(~peak)[a, b] > 5.2)
    peak[a[bare], b[bare]] = True
    a, b = np.nonzero(peak[pad:-pad, pad:-pad])
    out = np.zeros((SIDE // 2, SIDE // 2), np.uint8)
    tall = np.clip(np.round(h[pad:-pad, pad:-pad][a, b]), 3, 45).astype(np.uint8)
    np.maximum.at(out, (a // 2, b // 2), tall)
    out[(out > 0) & np.repeat(np.repeat(needles, 5, 0), 5, 1)] |= 128
    return out


def find_fields(ndvi, yellow, seen, cover, pad):
    """Segments that look alike on all passes, and what grows on each -> labels, kinds, tones"""
    look = np.dstack([ndvi['mar'], ndvi['apr'], ndvi['jun'], ndvi['aug'], yellow * 3]).astype(np.float64)
    look = nd.median_filter(look, size=(3, 3, 1))
    label = felzenszwalb(look, scale=5, sigma=0.4, min_size=40, channel_axis=2)
    ids = np.arange(label.max() + 1)
    mean = lambda v: nd.mean(v, label, ids)
    mar, apr, jun, aug, bloom = (mean(look[..., k]) for k in range(5))
    bloom = bloom / 3
    green = np.minimum(np.minimum(mar, apr), np.minimum(jun, aug))
    kind = np.full(len(ids), CEREAL)
    kind[(mar < 0.42) & (aug > 0.5)] = CORN
    kind[(green > 0.38) & (aug > 0.42)] = MEADOW
    kind[(bloom > 0.38) & (apr > 0.35) & (mean(seen) > 0.9)] = RAPE
    crop, grass = mean(cover == 40), mean(np.isin(cover, (30, 90)))
    kind[(grass > 0.6) & (kind != RAPE)] = MEADOW
    kind[crop + grass < 0.6] = 0
    # Parts of one field: side by side, the same crop, much the same look
    pairs = np.unique(np.concatenate([np.stack([label[:, 1:].ravel(), label[:, :-1].ravel()], 1), np.stack([label[1:].ravel(), label[:-1].ravel()], 1)]), axis=0)
    a, b = pairs[pairs[:, 0] != pairs[:, 1]].T
    alike = (kind[a] == kind[b]) & (np.abs(mar[a] - mar[b]) < 0.1) & (np.abs(aug[a] - aug[b]) < 0.1) & (np.abs(jun[a] - jun[b]) < 0.12)
    _, group = connected_components(coo_matrix((np.ones(alike.sum()), (a[alike], b[alike])), shape=(len(ids), len(ids))), directed=False)
    label = group[label]
    first = np.unique(group, return_index=True)[1]
    return label, kind[first], np.clip((nd.mean(look[..., 2], label, np.arange(len(first))) - 0.5) * 0.5, -0.12, 0.12)


def polygons(label, kind, tone, pad):
    """Outlines per tile: kind, colour, rings of x, z (m from the corner of the square)"""
    label = label[pad:-pad, pad:-pad]
    ids = np.where(kind[label] > 0, label + 1, 0).astype(np.int32)
    found = [(shapely.geometry.shape(g), int(v) - 1) for g, v in shapes(ids, mask=ids > 0, connectivity=4)]
    if not found:
        return [[] for _ in range(16)]
    # All at once, so that neighbours keep the same border
    smooth = shapely.coverage_simplify(np.array([g for g, _ in found]), 1.6)
    out = []
    for i in range(4):
        for j in range(4):
            box, mine = shapely.box(j * 50, i * 50, j * 50 + 50, i * 50 + 50), []
            for g, (_, s) in zip(smooth, found):
                if not g.intersects(box):
                    continue
                cut = g.intersection(box)
                for p in getattr(cut, 'geoms', [cut]):
                    if p.geom_type != 'Polygon' or p.area < 20:
                        continue
                    shade = 1 - tone[s] + (s * 7919 % 13 - 6) * 0.009
                    rings = [p.exterior, *(r for r in p.interiors if shapely.Polygon(r).area > 6)][:255]
                    mine.append((int(kind[s]), [min(255, int(c * shade)) for c in LOOK[kind[s]]], [np.round(np.array(r.coords)[:-1, ::-1] * 10).astype(np.int16) for r in rings]))
            out.append(mine)
    return out


def build(square, scenes, tiles):
    i, j = map(int, square.split('_'))
    x0, z0, pad = i * SIDE, j * SIDE, 30
    lons, lats = corners(x0 - 300, z0 - 300, SIDE + 600)
    here = shapely.box(min(lons), min(lats), max(lons), max(lats))
    a0, b0, n = x0 - pad * 10, z0 - pad * 10, SIDE // 10 + 2 * pad
    ndvi, yellow, seen, bright = {}, None, None, None
    for name, found in scenes.items():
        near = [p for g, p in found if g.intersects(here)]
        red, nir = (read([p[b] for p in near], a0, b0, 10, n, nodata=0) for b in ('red', 'nir'))
        ndvi[name] = np.where(red + nir > 0, (nir - red) / np.maximum(red + nir, 1), np.nan)
        if name == 'aug':
            bright = nir
        if name == 'apr':
            green, blue = (read([p[b] for p in near], a0, b0, 10, n, nodata=0) for b in ('green', 'blue'))
            seen = (green > 0) & (blue > 0)
            yellow = np.where(seen, (green - blue) / np.maximum(green + blue, 1), 0)
    holes = {k: round(float(np.isnan(v).mean()), 2) for k, v in ndvi.items() if np.isnan(v).any()}
    ndvi['mar'] = np.nan_to_num(ndvi['mar'], nan=0.4)
    ndvi['apr'] = np.where(np.isnan(ndvi['apr']), ndvi['mar'], ndvi['apr'])
    ndvi['jun'] = np.nan_to_num(ndvi['jun'], nan=0.5)
    ndvi['aug'] = np.nan_to_num(ndvi['aug'], nan=0.4)
    cover = read([COVER.format(int(la // 3 * 3), int(lo // 3 * 3)) for la, lo in {(la // 3, lo // 3): (la, lo) for la, lo in zip(lats, lons)}.values()], a0, b0, 10, n, Resampling.nearest)
    label, kind, tone = find_fields(ndvi, yellow, seen.astype(float), cover, pad)
    inner = (slice(pad, -pad),) * 2
    # Needles are green in March, and darker than leaves in summer
    needles = (nd.uniform_filter(ndvi['mar'], 2) > 0.5) & (nd.uniform_filter(bright, 2) < 2900)
    trees = find_trees(x0, z0, quadkeys(lons, lats), needles[inner])
    # Only for the tiles there are
    there = np.array([[(i * 4 + a, j * 4 + b) in tiles for b in range(4)] for a in range(4)])
    trees *= np.kron(there, np.ones((250, 250), np.uint8)).astype(np.uint8)
    # Grass nobody mows: out of town. 20 m cells
    town = nd.uniform_filter((cover == 50).astype(np.float32), 17)
    wild = ((town < 0.1) & np.isin(cover, (10, 20, 30, 40, 90)))[inner][::2, ::2].astype(np.uint8)
    out = bytearray(struct.pack('<HH', 0x5247, 1)) + trees.tobytes() + wild.tobytes()
    for tile, on in zip(polygons(label, kind, tone, pad), there.ravel()):
        tile = tile if on else []
        out += struct.pack('<H', len(tile))
        for k, (r, g, b), rings in tile:
            out += struct.pack('<BHB', k, (r >> 3) << 11 | (g >> 2) << 5 | b >> 3, len(rings))
            for ring in rings:
                out += struct.pack('<H', len(ring)) + ring.astype('<i2').tobytes()
    return gzip.compress(bytes(out), 9, mtime=0), holes, int((trees > 0).sum())


def main():
    folder, only = sys.argv[1], sys.argv[2:]
    os.makedirs(folder, exist_ok=True)
    city = os.path.join(os.path.dirname(__file__), '../../public/city')
    names = (re.fullmatch(r'(-?\d+)_(-?\d+)\.bin', os.path.basename(f)) for f in glob.glob(f'{city}/**/*.bin', recursive=True))
    tiles = {(int(m[1]), int(m[2])) for m in names if m}
    squares = set(only) or {f'{i * TILE // SIDE}_{j * TILE // SIDE}' for i, j in tiles}
    todo = sorted(s for s in squares if not os.path.exists(f'{folder}/{s}.bin'))
    print(f'{len(todo)} of {len(squares)} squares to do', flush=True)
    if not todo:
        return
    lons, lats = zip(*(c for s in squares for c in zip(*corners(int(s.split('_')[0]) * SIDE, int(s.split('_')[1]) * SIDE, SIDE))))
    scenes = find_scenes([min(lons), min(lats), max(lons), max(lats)])
    print({k: len(v) for k, v in scenes.items()}, flush=True)

    def work(s):
        try:
            data, holes, trees = build(s, scenes, tiles)
            with open(f'{folder}/{s}.part', 'wb') as f:
                f.write(data)
            os.replace(f'{folder}/{s}.part', f'{folder}/{s}.bin')
            print(s, len(data), 'bytes', trees, 'trees', holes or '', flush=True)
        except Exception as e:  # the next run does it again
            print(s, 'FAILED', repr(e)[:300], flush=True)
    with ThreadPoolExecutor(int(os.environ.get('THREADS', '12'))) as pool:
        list(pool.map(work, todo))


if __name__ == '__main__':
    main()
