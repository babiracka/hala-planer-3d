"""
Banks, quays, dikes and cuttings that the 20 m grid of the tiles cannot show -> public/relief/{i}_{j}.bin, squares of
2 km (format: src/city/relief.ts). Second step, after relief-ground.ts:

  pip install numpy scipy pillow pyproj
  python3 scripts/city/build-relief.py /tmp/ground.jsonl /tmp/mapterhorn [i_j ...]      (squares; none = all. Few at a time only to try something out:
                                                                        edges are matched only among those of one run)

Heights come from Mapterhorn, which in Poland serves the 1 m model of GUGiK (see heights-mapterhorn.py); its tiles are
kept in the second folder. A file holds how much higher than the coarse grid the real ground is, every 2.5 m, only for
squares of 20 m where that matters. What has a height of its own in some other file stays where it is: streets with
traffic, rails, landmarks, ditches, trails; houses keep their doorsteps. Lamps, benches and signs that stand on ground
that moves come along. The same tiles give the same files, and a second run changes nothing.
"""
import gzip
import json
import math
import os
import struct
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')
OUT = os.path.join(ROOT, 'public/relief')
SIDE, TILE, COARSE, STEP = 2000, 500, 20, 2.5
PER, CELLS = int(COARSE / STEP), TILE // COARSE  # fine steps in a coarse one; coarse cells along a tile
PAD = 80  # metres looked at around a square
HALL = 129.09  # HALL_ZERO of heights.mjs: where a tile does not tell
ZOOM, PX = 15, 512
LINE_MINOR, LINE_MAIN, FIXED = 6, 10, 99  # kinds of lines: track, tertiary, ditches and trails
RAIL = (1, 2)
L_BRIDGE = 4
# Steepest the ground may get away from what stays (m per m); along small streets; beside houses
SLOPE, LANE, HOUSE = 0.8, 0.1, 0.7
# Worth a finer grid from here on, and what still joins such a place (m)
SEED, JOIN = 0.8, 0.5
UNIT = 0.05
WATER_UP = 0.3
GENTLE, MUCH, FADE = 0.17, 0.04, 0.12  # small streets: steeper than this and by so much more than before; how fast the relief comes back around
UNDERPASS = 4  # a path this far below the ground (m)
MAGIC = 0x4C52  # "RL"

COS, SIN, OFF_X, OFF_Z = math.cos(math.radians(-2.70664)), math.sin(math.radians(-2.70664)), 6.54, 5.27
to_lonlat = Transformer.from_crs('+proj=tmerc +lat_0=51.02976 +lon_0=17.069983 +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m', 4326, always_xy=True)


def to_world(x, z):
    """Hall -> pixels of the web map at ZOOM"""
    a, b = x - OFF_X, z - OFF_Z
    lon, lat = to_lonlat.transform(-(-SIN * a + COS * b), -(COS * a + SIN * b))
    size = PX * 2 ** ZOOM
    return (lon + 180) / 360 * size - 0.5, (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * size - 0.5


def heights_at(x, z, cache):
    """Real ground above sea level; NaN where nobody has measured it this finely (an empty file in the cache)"""
    u, v = to_world(x, z)
    i0, j0 = int(u.min()) // PX, int(v.min()) // PX
    i1, j1 = (int(u.max()) + 1) // PX, (int(v.max()) + 1) // PX
    src = np.full(((j1 - j0 + 1) * PX, (i1 - i0 + 1) * PX), np.nan, np.float32)
    want = [(i, j, os.path.join(cache, f'{ZOOM}_{i}_{j}.webp')) for i in range(i0, i1 + 1) for j in range(j0, j1 + 1)]
    miss = [q for q in want if not os.path.exists(q[2])]
    if miss:
        part = f'.{os.getpid()}'
        args = [a for i, j, f in miss for a in ('-o', f + part, f'https://tiles.mapterhorn.com/{ZOOM}/{i}/{j}.webp')]
        got = subprocess.run(['curl', '-sS', '--retry', '4', '--retry-connrefused', '-m', '120', '-Z', '--parallel-max', '8', '-w', '%{http_code} %{filename_effective}\n', *args], check=True, capture_output=True, text=True)
        codes = {f: code for code, f in (line.split(' ', 1) for line in got.stdout.splitlines())}
        for _, _, f in miss:
            code = codes.get(f + part)
            if code == '404':
                open(f + part, 'w').close()
            elif code != '200':
                raise RuntimeError(f'{f}: HTTP {code}')
            os.replace(f + part, f)
    for i, j, f in want:
        if not os.path.getsize(f):
            continue
        a = np.asarray(Image.open(f).convert('RGB'), dtype=np.float64)
        src[(j - j0) * PX:(j - j0 + 1) * PX, (i - i0) * PX:(i - i0 + 1) * PX] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return nd.map_coordinates(src, [v - j0 * PX, u - i0 * PX], order=1)


class Canvas:
    """Draws shapes of the hall's coordinates into an array over the nodes, twice as fine as they are"""
    def __init__(self, x0, z0, n):
        self.x0, self.z0, self.m = x0, z0, n * 2 - 1

    def at(self, pts):
        p = np.asarray(pts, float).reshape(-1, 2)
        return np.stack([(p[:, 1] - self.z0) / STEP * 2, (p[:, 0] - self.x0) / STEP * 2], 1)

    def new(self, fill=0, mode='L'):
        img = Image.new(mode, (self.m, self.m), fill)
        return img, ImageDraw.Draw(img)

    def ring(self, draw, pts, fill=1):
        p = self.at(pts)
        if len(p) > 2:
            draw.polygon([tuple(q) for q in p], fill=fill)

    def line(self, draw, pts, half, fill=1):
        p, r = self.at(pts), half / STEP * 2
        for a, b in zip(p[:-1], p[1:]):
            d = b - a
            l = math.hypot(*d)
            if l < 1e-6:
                continue
            s = np.array([-d[1], d[0]]) / l * r
            draw.polygon([tuple(a + s), tuple(b + s), tuple(b - s), tuple(a - s)], fill=fill)
        for q in p:
            draw.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=fill)


def away(mask):
    """Metres to the nearest pixel that is set; and the index of that pixel for each node"""
    if not mask.any():
        return np.full(((mask.shape[0] + 1) // 2,) * 2, 1e6), None
    d, at = nd.distance_transform_edt(~mask, return_indices=True)
    return d[::2, ::2] * STEP / 2, at[:, ::2, ::2]


def coarse_ground(tiles, gi, gj, n):
    """The ground of the finished tiles on a grid of 20 m from node (gi, gj), and the same between its nodes"""
    c = np.full((n, n), np.nan)
    for t in tiles:
        a, b = t['ix'] * CELLS - gi, t['iz'] * CELLS - gj
        h = np.array(t['heights']).reshape(CELLS + 1, CELLS + 1)
        a0, a1, b0, b1 = max(a, 0), min(a + CELLS + 1, n), max(b, 0), min(b + CELLS + 1, n)
        if a0 < a1 and b0 < b1:
            c[a0:a1, b0:b1] = h[a0 - a:a1 - a, b0 - b:b1 - b]
    m = (n - 1) * PER + 1
    k = np.arange(m) / PER
    i = np.minimum(k.astype(int), n - 2)
    f = k - i
    i, j, u, v = i[:, None], i[None, :], f[:, None], f[None, :]
    p, q, r, s = c[i, j], c[i + 1, j], c[i, j + 1], c[i + 1, j + 1]
    # The same triangles as in the game
    missing = 0 * (p + q + r + s)  # three known corners do not make a square
    return c, np.where(u > v, p + (q - p) * u + (s - q) * v, p + (r - p) * v + (s - r) * u) + missing


def level_of(key):
    """What the heights of a tile start from: the circuits have a zero of their own, and GUGiK's server and the mirror
    differ by 0.2 m, so that regions built from one or the other do as well"""
    k = np.arange(CELLS + 1) * COARSE
    x, z = np.meshgrid(key[0] * TILE + k, key[1] * TILE + k, indexing='ij')
    off = (heights_at(x, z, _cache) - np.array(_tiles[key]['heights']).reshape(x.shape)).ravel()
    off = np.sort(off[~np.isnan(off)])
    if off.size < (CELLS + 1) ** 2 / 4:
        return None
    # Where most of the nodes agree, whatever banks and cuttings there are: the shortest stretch with 40 % of them
    n = int(off.size * 0.4)
    i = int(np.argmin(off[n:] - off[:-n]))
    return float(off[i:i + n].mean())


def level_at(x, z):
    """The same between the middles of the tiles, so that neighbours agree along their edges"""
    u, v = x / TILE - 0.5, z / TILE - 0.5
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    total, weight = np.zeros(x.shape), np.zeros(x.shape)
    for a in np.unique(i):
        for b in np.unique(j):
            at = (i == a) & (j == b)
            for p in (0, 1):
                for q in (0, 1):
                    h = _levels.get((a + p, b + q))
                    if h is None:
                        continue
                    w = np.abs(1 - p - (u[at] - a)) * np.abs(1 - q - (v[at] - b)) + 1e-9
                    total[at] += w * h
                    weight[at] += w
    return np.where(weight > 0, total / np.maximum(weight, 1e-12), HALL)


def shape_ground(tiles, x0, z0, n, cache):
    """-> how far the ground is off the coarse one at the nodes, which of them have tiles, and which are under houses"""
    gi, gj, nc = round(x0 / COARSE), round(z0 / COARSE), (n - 1) // PER + 1
    nodes, flat = coarse_ground(tiles, gi, gj, nc)
    there = ~np.isnan(flat)
    xs, zs = np.meshgrid(x0 + np.arange(n) * STEP, z0 + np.arange(n) * STEP, indexing='ij')
    real = heights_at(xs, zs, cache) - level_at(xs, zs)
    cv = Canvas(x0, z0, n)

    fixed_i, fixed = cv.new()
    lane_i, lane = cv.new()
    for t in tiles:
        for kind, flags, width, pts, _ in t['decks']:
            if LINE_MINOR <= kind < LINE_MAIN and not flags & L_BRIDGE:
                cv.line(lane, pts, width / 2 + 1)
        for kind, width, pts in t['lines']:
            if kind >= LINE_MAIN or kind in RAIL:
                cv.line(fixed, pts, width / 2 + (0.3 if kind == FIXED else 2.6))  # a step of the grid more: nodes beside it pull it along
            elif kind >= LINE_MINOR:
                cv.line(lane, pts, width / 2 + 1)
        for k in range(0, len(t['keep']), 3):
            x, z, size = t['keep'][k:k + 3]
            cv.ring(fixed, [x - size / 2, z - size / 2, x + size / 2, z - size / 2, x + size / 2, z + size / 2, x - size / 2, z + size / 2])
    d_fixed, _ = away(np.asarray(fixed_i) > 0)
    d_lane, _ = away(np.asarray(lane_i) > 0)

    # Water: level up to its edge, and the ground beside it as high as a step away from it
    water_i, _ = cv.new()
    water = np.zeros((cv.m, cv.m), bool)
    for t in tiles:
        for rings in t['water']:
            img, draw = cv.new()
            cv.ring(draw, rings[0])
            for hole in rings[1:]:
                cv.ring(draw, hole, 0)
            water |= np.asarray(img) > 0
    if np.isnan(real).any():
        # Back to the coarse ground before the measured one ends
        edge = np.minimum(1, nd.distance_transform_edt(~np.isnan(real)) * STEP / 40)
        real = np.where(np.isnan(flat), real, flat + (np.nan_to_num(real) - flat) * edge)
        unknown = np.isnan(real) & np.isnan(flat)  # only beyond the edge of the world
        if unknown.any() and not unknown.all():
            near = nd.distance_transform_edt(unknown, return_distances=False, return_indices=True)
            real = np.where(np.isnan(real), flat, real)[tuple(near)]
    want = nd.gaussian_filter(np.where(np.isnan(real), flat, real), 0.5)
    if water.any():
        inner = nd.distance_transform_edt(np.pad(water, 1, mode='edge'))[1:-1, 1:-1] * STEP / 2
        outer = nd.distance_transform_edt(~water) * STEP / 2
        bed = inner[::2, ::2] >= 1.2
        dry = outer[::2, ::2] >= 1.2
        # As high as the nearest coarse node in the water, else as the lowest water around
        wet_nodes = bed[::PER, ::PER] & ~np.isnan(nodes)
        low = nd.minimum_filter(np.where(bed, want, 1e3), 9)
        if wet_nodes.any():
            d, at = nd.distance_transform_edt(~wet_nodes, return_indices=True)
            near = np.kron(d * COARSE, np.ones((PER, PER)))[:n, :n]
            near = np.pad(near, ((0, n - near.shape[0]), (0, n - near.shape[1])), mode='edge')
            level = nodes[at[0], at[1]]
            level = np.pad(np.kron(level, np.ones((PER, PER)))[:n, :n], ((0, max(0, n - level.shape[0] * PER)),) * 2, mode='edge')
            low = np.where((near < 45) & (np.abs(level - low) < 1.5), level, low)
        if dry.any():
            at = nd.distance_transform_edt(~dry, return_indices=True, return_distances=False)
            want = np.where(dry, want, want[at[0], at[1]])
        beside = nd.minimum_filter(np.where(bed, low, 1e3), 5)
        want = np.where(beside < 500, np.maximum(want, beside), want)
        # Evenly through the edge of the water, which stands WATER_UP (tileMesh.ts) above this: a bend there would show as
        # teeth as long as the grid is wide
        level = np.where(bed, low, beside)
        drop = np.clip((want - level - WATER_UP) / 3, 0.5, 1.5)
        down = level + WATER_UP + (outer - inner)[::2, ::2] * drop
        want = np.where(level < 500, np.clip(down, level, np.maximum(want, level)), want)
    else:
        bed = np.zeros((n, n), bool)

    # Small streets: even across, and never steep
    soft = nd.gaussian_filter(want, 2.5)
    k = np.clip(1 - d_lane / 3, 0, 1) * ~bed
    want = want * (1 - k) + soft * k

    # Houses: not above their doorsteps, not below their walls
    lo_i, lo = cv.new(0.0, 'F')
    hi_i, hi = cv.new(0.0, 'F')
    house_i, house = cv.new()
    for t in tiles:
        for ground, drop, pts in t['houses']:
            cv.ring(house, pts)
            cv.ring(lo, pts, ground - drop + 0.1)
            cv.ring(hi, pts, ground + 0.3)
    d, at = away(np.asarray(house_i) > 0)
    if at is not None:
        lo_at, hi_at = np.asarray(lo_i)[at[0], at[1]], np.asarray(hi_i)[at[0], at[1]]
        room = np.maximum(0, d - 3) * HOUSE
        bottom, roof = np.minimum(lo_at, flat) - room, np.maximum(hi_at, flat) + room
    else:
        bottom, roof = np.full((n, n), -1e3), np.full((n, n), 1e3)

    # Embankments of streets: the ground comes up to them but not through them. Bridges keep their clearance
    top_i, top = cv.new(1e3, 'F')
    deck_i, deck = cv.new()
    parts = []
    decks = [q for t in tiles for q in t['decks']]

    def stays(q):
        return q[1] & L_BRIDGE or q[0] >= LINE_MAIN or q[0] in RAIL
    small = [(pts, None) for t in tiles for kind, _, pts in t['lines'] if LINE_MINOR <= kind < LINE_MAIN]
    small += [(q[3], q[4]) for q in decks if not stays(q) and q[0] >= LINE_MINOR]
    held_up = []
    joints = {(round(q[3][k * 2] * 2), round(q[3][k * 2 + 1] * 2)) for q in decks if stays(q) for k in range(len(q[4]))}
    for q in decks:
        kind, flags, width, pts, y = q
        u, v = [np.clip(np.round((np.array(pts[k::2]) - o) / STEP).astype(int), 0, n - 1) for k, o in ((0, x0), (1, z0))]
        below = not stays(q) and (want[u, v] - np.array(y)).max() > UNDERPASS
        for i in range(1, len(y)):
            # Small ones come to lie on the finer ground in the game (`layDown` in relief.ts), but not where they meet one
            # that stays. Paths on banks are often metres too low: nothing may be dug down to them, but to the
            # ones that pass under an embankment
            if not stays(q) and not below and not any((round(pts[k * 2] * 2), round(pts[k * 2 + 1] * 2)) in joints for k in (i - 1, i)):
                continue
            if not below:
                held_up.append((pts[i * 2 - 2:i * 2 + 2], y[i - 1:i + 1]))
            parts.append((min(y[i - 1], y[i]) + (0.5 if below else -3 if flags & L_BRIDGE else -0.06), width / 2 + 0.8, pts[i * 2 - 2:i * 2 + 2]))
    for y, half, pts in sorted(parts, key=lambda q: -q[0]):
        cv.line(deck, pts, half)
        cv.line(top, pts, half, y)
    d, at = away(np.asarray(deck_i) > 0)
    if at is not None:
        # The lowest of those around a node
        y = nd.minimum_filter(np.asarray(top_i), 3)[at[0], at[1]]
        roof = np.minimum(roof, np.maximum(y, flat) + d * SLOPE)

    steep = np.where(d_lane < 0.1, LANE, SLOPE)
    bottom, roof = np.maximum(bottom - flat, -d_fixed * steep), np.minimum(roof - flat, d_fixed * steep)

    def within(v):
        return np.minimum(np.maximum(v, bottom), roof)
    want = np.where(there, want, 0)
    bottom, roof, flat = (np.where(there, v, 0) for v in (bottom, roof, flat))
    off = within(want - flat)
    # Where it was held back its crest would show as teeth on the grid
    held = nd.binary_dilation(np.abs(off - (want - flat)) > 0.05, iterations=2) & ~bed
    for _ in range(2):
        off = np.where(held, within(nd.gaussian_filter(off, 0.9)), off)
    return np.where(there, off, 0), there, np.asarray(house_i)[::2, ::2] > 0, d_lane < 2, (x0, z0, flat, small, held_up, np.where(d_fixed < 0.1, 0, -0.3))


def soften(off, x0, z0, flat, small, held_up, cut):
    """Takes the relief back where a small street would become steep, or where the ground would cover a deck that stays;
    `cut`: how far down the ground may go for that"""
    n = off.shape[0]

    def along(pts, step):
        p = np.asarray(pts, float).reshape(-1, 2)
        for i in range(1, len(p)):
            k = np.arange(0, max(np.hypot(*(p[i] - p[i - 1])), 1e-6), step) / max(np.hypot(*(p[i] - p[i - 1])), 1e-6)
            yield i, k, p[i - 1] + (p[i] - p[i - 1]) * k[:, None]

    a, b, old = [], [], []
    for pts, y in small:
        for i, k, q in along(pts, 1.25):
            if len(k) < 5:
                continue
            a.append(q[:-4])
            b.append(q[4:])
            old.append(np.full(len(k) - 4, np.nan if y is None else abs(y[i] - y[i - 1]) * (k[4] - k[0]) / 5))
    if a:
        a, b, old = [(np.concatenate(v) - o) / STEP for v, o in ((a, (x0, z0)), (b, (x0, z0)))] + [np.concatenate(old)]
        ok = ((a >= 0) & (a < n - 1) & (b >= 0) & (b < n - 1)).all(1)
        a, b, old = a[ok].T, b[ok].T, old[ok]
        ground = np.nan_to_num(flat)
        at = lambda h, p: nd.map_coordinates(h, p, order=1)
        old = np.where(np.isnan(old), np.abs(at(ground, a) - at(ground, b)) / 5, old)
        bad = np.zeros((n, n), bool)
        for _ in range(6):
            now = np.abs(at(ground + off, a) - at(ground + off, b)) / 5
            steep = (now > GENTLE) & (now > old + MUCH) & (np.maximum(np.abs(at(off, a)), np.abs(at(off, b))) > 0.03)
            if not steep.any():
                break
            for p in (a, b):
                bad[tuple(np.round(p[:, steep]).astype(int))] = True
            room = np.maximum(0, nd.distance_transform_edt(~bad) * STEP - 4) * FADE
            off = np.clip(off, -room, room)
    for pts, y in held_up:
        p = np.asarray(pts, float).reshape(-1, 2)
        for i in range(1, len(p)):
            k = np.linspace(0, 1, int(np.hypot(*(p[i] - p[i - 1]))) + 2)
            q = p[i - 1] + (p[i] - p[i - 1]) * k[:, None]
            u, v = np.floor((q.T - np.array([[x0], [z0]])) / STEP).astype(int)
            top = y[0] + (y[1] - y[0]) * k - 0.05
            ok = (u >= 0) & (v >= 0) & (u < n - 1) & (v < n - 1)
            for c, d in ((0, 0), (1, 0), (0, 1), (1, 1)):
                e = u[ok] + c, v[ok] + d
                np.minimum.at(off, e, np.nan_to_num(np.maximum(top[ok] - flat[e], cut[e])))
    return off


def select(off, there, house, lane, rest):
    """Squares of 20 m that get the finer grid, and the heights with level borders around them"""
    n = (off.shape[0] - 1) // PER
    # A few nodes at least, and none of those that a house hides
    seen = np.where(house, 0, np.abs(off))
    along = np.where(lane, seen * 2.5, seen)  # small streets run out of it gently
    seeds, joins = np.zeros((n, n), int), np.zeros((n, n), int)
    for a in range(0, PER + 1):
        for b in range(0, PER + 1):
            part = seen[a:a + n * PER, b:b + n * PER][::PER, ::PER]
            seeds[:part.shape[0], :part.shape[1]] += part > SEED
            part = along[a:a + n * PER, b:b + n * PER][::PER, ::PER]
            joins[:part.shape[0], :part.shape[1]] += part > JOIN
    ok = there[PER // 2::PER, PER // 2::PER][:n, :n]
    on = nd.binary_propagation((seeds > 3) & ok, mask=(joins > 3) & ok, structure=np.ones((3, 3)))
    # Nodes that also belong to a square without it are on its triangles
    fine = np.kron(on, np.ones((PER, PER), bool))
    fine = np.pad(fine, ((1, 1), (1, 1)))
    inside = fine[:-1, :-1] & fine[1:, :-1] & fine[:-1, 1:] & fine[1:, 1:]
    d = nd.distance_transform_edt(np.pad(inside, 1))[1:-1, 1:-1] * STEP
    return on, soften(np.clip(off, -d * 0.4, d * 0.4) * inside, *rest) * inside


_tiles, _levels, _cache = None, {}, None


def read_tiles(path):
    with open(path) as f:
        out = [json.loads(l) for l in f]
    return {(t['ix'], t['iz']): t for t in out}


def build(job):
    square, levels = job
    _levels.update(levels)
    i, j = map(int, square.split('_'))
    near = [_tiles[k] for k in ((a, b) for a in range(i * 4 - 1, i * 4 + 5) for b in range(j * 4 - 1, j * 4 + 5)) if k in _tiles]
    x0, z0, pad = i * SIDE - PAD, j * SIDE - PAD, int(PAD / STEP)
    n = int((SIDE + 2 * PAD) / STEP) + 1
    on, off = select(*shape_ground(near, x0, z0, n, _cache))
    c, m = PAD // COARSE, SIDE // COARSE
    for a in range(4):
        for b in range(4):
            if (i * 4 + a, j * 4 + b) not in _tiles:
                on[c + a * CELLS:c + (a + 1) * CELLS, c + b * CELLS:c + (b + 1) * CELLS] = False
    core = slice(c * PER, (c + m) * PER + 1)
    return square, on[c:c + m, c:c + m], np.round(off[core, core] / UNIT).astype(np.int16)


def join_edges(built):
    """Shapes are drawn a pixel apart in two squares now and then: along a common edge the smaller step counts"""
    for di, dj in ((1, 0), (0, 1)):
        for name, (_, off) in built.items():
            i, j = map(int, name.split('_'))
            other = built.get(f'{i + di}_{j + dj}')
            if other:
                mine, its = (off[-1], other[1][0]) if di else (off[:, -1], other[1][:, 0])
                mine[:] = its[:] = np.where(np.abs(mine) < np.abs(its), mine, its)


def encode(job):
    on, off = job
    masks, values = [], []
    for a in range(4):
        for b in range(4):
            p, q = a * CELLS, b * CELLS
            mine = on[p:p + CELLS, q:q + CELLS]
            masks.append(np.packbits(mine.ravel(), bitorder='little').tobytes())
            for u, v in zip(*np.nonzero(mine)):
                cell = off[(p + u) * PER:(p + u + 1) * PER + 1, (q + v) * PER:(q + v + 1) * PER + 1]
                values.append(np.diff(cell, axis=1, prepend=np.int16(0)).ravel())
    data = None
    if values:
        flat = np.concatenate(values).astype('<i2')
        by = flat.view(np.uint8).reshape(-1, 2)
        raw = struct.pack('<HH', MAGIC, 1) + b''.join(masks) + by[:, 0].tobytes() + by[:, 1].tobytes()
        data = gzip.compress(raw, 9, mtime=0)
    return data, len(values)


class Finer:
    """Finished squares, to ask how much higher than the coarse grid the ground is somewhere"""
    def __init__(self, files):
        self.files, self.cells = files, {}

    def square(self, name):
        if name not in self.cells:
            found = self.cells[name] = {}
            if self.files.get(name):
                raw = gzip.decompress(self.files[name])
                size, bits = (PER + 1) ** 2, math.ceil(CELLS * CELLS / 8)
                on = [np.flatnonzero(np.unpackbits(np.frombuffer(raw, np.uint8, bits, 4 + t * bits), bitorder='little')) for t in range(16)]
                count, at = sum(map(len, on)), 4 + 16 * bits
                low, high = (np.frombuffer(raw, np.uint8, count * size, at + k * count * size) for k in (0, 1))
                all_ = np.cumsum((low.astype(np.uint16) | high.astype(np.uint16) << 8).astype(np.int16).reshape(-1, PER + 1, PER + 1), axis=2) * UNIT
                keys = ((t // 4 * CELLS + k // CELLS, t % 4 * CELLS + k % CELLS) for t in range(16) for k in on[t])
                found.update(zip(keys, all_))
        return self.cells[name]

    def at(self, x, z):
        i, j = math.floor(x / SIDE), math.floor(z / SIDE)
        u, v = (x - i * SIDE) / COARSE, (z - j * SIDE) / COARSE
        cell = self.square(f'{i}_{j}').get((int(u), int(v)))
        if cell is None:
            return 0.0
        a, b = u % 1 * PER, v % 1 * PER
        p, q = int(a), int(b)
        a, b = a - p, b - q
        return float((cell[p, q] * (1 - a) + cell[p + 1, q] * a) * (1 - b) + (cell[p, q + 1] * (1 - a) + cell[p + 1, q + 1] * a) * b)


def move_things(was, now):
    """Lamps, benches and signs keep their height in files of their own (src/city/lampFormat.ts)"""
    for name in [f'{what}-{city}.bin' for city in ('city', 'poznan') for what in ('lamps', 'furniture', 'signs')]:
        path, moved, o = os.path.join(ROOT, 'public', name), 0, 4
        data = bytearray(open(path, 'rb').read())
        for _ in range(struct.unpack_from('<H', data, 2)[0]):
            ix, iz, n = struct.unpack_from('<hhH', data, o)
            o += 6
            heights = np.array(_tiles[ix, iz]['heights']).reshape(CELLS + 1, CELLS + 1) if (ix, iz) in _tiles else None
            for o in range(o, o + n * 8, 8):
                if heights is None:
                    continue
                a, b, y = struct.unpack_from('<hhh', data, o)
                a, b = a * 0.02 + TILE / 2, b * 0.02 + TILE / 2
                x, z = ix * TILE + a, iz * TILE + b
                old, new = was.at(x, z), now.at(x, z)
                if abs(new - old) < 0.02:
                    continue
                i, j = min(CELLS - 1, max(0, int(a // COARSE))), min(CELLS - 1, max(0, int(b // COARSE)))
                u, v = a / COARSE - i, b / COARSE - j
                p, s, q = heights[i, j], heights[i + 1, j + 1], heights[i + 1, j] if u > v else heights[i, j + 1]
                ground = p + (q - p) * u + (s - q) * v if u > v else p + (q - p) * v + (s - q) * u
                if abs(ground + old - y / 100) < 0.4:  # not one on a bridge
                    struct.pack_into('<h', data, o + 4, y + round((new - old) * 100))
                    moved += 1
            o += 8 if n else 0
        if moved:
            with open(path, 'wb') as f:
                f.write(data)
        print(name, moved, 'moved')


def main():
    global _tiles, _cache
    ground, _cache, only = sys.argv[1], sys.argv[2], sys.argv[3:]
    os.makedirs(_cache, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    _tiles = read_tiles(ground)
    squares = sorted(set(only) or {f'{a // 4}_{b // 4}' for a, b in _tiles})

    def around(square):
        i, j = map(int, square.split('_'))
        return [k for k in ((a, b) for a in range(i * 4 - 2, i * 4 + 6) for b in range(j * 4 - 2, j * 4 + 6)) if k in _tiles]
    need = sorted({k for s in squares for k in around(s)})
    was = {f[:-4]: open(os.path.join(OUT, f), 'rb').read() for f in os.listdir(OUT)}
    now, cells = dict(was), 0
    # Forked: all share the tiles read here
    with ProcessPoolExecutor(int(os.environ.get('JOBS', '4'))) as pool:
        levels = {}
        for k, v in zip(need, pool.map(level_of, need, chunksize=16)):
            levels[k] = v
            if len(levels) % 500 == 0:
                print(len(levels), 'of', len(need), 'tiles looked at', flush=True)
        levels = {k: v for k, v in levels.items() if v is not None}
        # One that stands out among its neighbours is a mistake
        levels = {(a, b): float(np.median([levels[k] for k in ((a + p, b + q) for p in (-1, 0, 1) for q in (-1, 0, 1)) if k in levels])) for a, b in levels}
        print('heights start from', *np.round(np.percentile(list(levels.values()), (0, 5, 50, 95, 100)), 2), 'm', flush=True)
        built = {}
        for name, on, off in pool.map(build, [(s, {k: levels[k] for k in around(s) if k in levels}) for s in squares]):
            built[name] = on, off
            if len(built) % 50 == 0:
                print(len(built), 'of', len(squares), 'squares shaped', flush=True)
        join_edges(built)
        for name, (data, count) in zip(built, pool.map(encode, built.values())):
            now[name], cells = data, cells + count
            print(name, count, 'squares of 20 m,', len(data or b''), 'bytes', flush=True)
    # All at once: a run that was stopped has changed nothing
    move_things(Finer(was), Finer(now))
    for name in squares:
        path = os.path.join(OUT, f'{name}.bin')
        if now[name]:
            with open(path, 'wb') as f:
                f.write(now[name])
        elif os.path.exists(path):
            os.remove(path)
    print(f'{len(squares)} squares, {cells} squares of 20 m, {sum(len(now[s] or b"") for s in squares) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
