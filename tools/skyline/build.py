"""Le Alpi vere viste da Cuneo: rilievo reale compresso in distanza ma con gli angoli giusti."""
import json, math, pathlib

import numpy as np
from PIL import Image
from scipy import ndimage

from fetch import LAT, LON, OUT as DEM, ZOOM, tile

WORLD = DEM.parents[2] / 'public' / 'world'
AZIMUTHS, NEAR, FAR, STEP, RINGS = 1800, 4500, 74000, 90, 84
SHELL = (1500, 4200)          # raggi a cui il rilievo viene disegnato nel gioco
LIFT = 1.55                   # un poco più alte del vero, come le ricorda chi ci abita


def load():
    tiles = {tuple(map(int, p.stem.split('_')[1:])): p for p in DEM.glob(f'{ZOOM}_*.png')}
    xs, ys = sorted({k[0] for k in tiles}), sorted({k[1] for k in tiles})
    rgb = lambda k: np.asarray(Image.open(tiles[k]).convert('RGB'), dtype=np.float32)
    height = lambda a: a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return np.vstack([np.hstack([height(rgb((x, y))) for x in xs]) for y in ys]), xs[0], ys[0]


def main():
    dem, tx, ty = load()
    dem = np.maximum(dem, 0)
    metres = 40075016 * math.cos(math.radians(LAT)) / 2 ** ZOOM / 256
    cx, cy = tile(LAT, LON, ZOOM)
    cx, cy = (cx - tx) * 256, (cy - ty) * 256
    smooth = ndimage.gaussian_filter(dem, 1.6)
    gy, gx = np.gradient(smooth, metres)
    az = np.linspace(0, math.tau, AZIMUTHS, endpoint=False)
    dist = np.arange(NEAR, FAR, STEP)
    px = cx + np.outer(np.sin(az), dist) / metres
    py = cy - np.outer(np.cos(az), dist) / metres
    pick = lambda a: ndimage.map_coordinates(a, [py, px], order=1, mode='nearest')
    alt = pick(dem)
    here = float(ndimage.map_coordinates(dem, [[cy], [cx]], order=1)[0])
    angle = (alt - here - dist ** 2 / (2 * 6371000) * .87) / dist

    # Ogni anello tiene il punto più alto del suo intervallo: le creste non si perdono
    edges = np.searchsorted(dist, np.geomspace(NEAR, FAR, RINGS + 1))
    edges[-1] = len(dist)
    best = np.stack([a + np.argmax(angle[:, a:b], 1) for a, b in zip(edges, edges[1:])], 1)
    take = lambda a: np.take_along_axis(a, best, 1)
    ang, altitude, far = take(angle), take(alt), dist[best]
    nx, nz = -take(pick(gx)), -take(pick(gy))

    t = np.log(far / NEAR) / math.log(FAR / NEAR)
    shell = SHELL[0] + (SHELL[1] - SHELL[0]) * t
    x, z = np.sin(az)[:, None] * shell, -np.cos(az)[:, None] * shell
    y = ang * LIFT * shell
    n = np.dstack([nx * 1.4, np.ones_like(nx), nz * 1.4])
    n /= np.linalg.norm(n, axis=2, keepdims=True)

    # Si tengono solo i triangoli che da terra si possono vedere
    hidden = ang < np.maximum.accumulate(np.pad(ang, ((0, 0), (1, 0)), constant_values=-1)[:, :-1], 1) - .006
    keep = ~hidden & (ang > .004)
    ids = np.arange(AZIMUTHS * RINGS).reshape(AZIMUTHS, RINGS)
    a, b = ids[:, :-1], np.roll(ids, -1, 0)[:, :-1]
    c, d = np.roll(ids, -1, 0)[:, 1:], ids[:, 1:]
    k = keep.ravel()
    quads = np.stack([a, b, c, d], -1).reshape(-1, 4)
    quads = quads[k[quads].any(1)]
    index = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    used, index = np.unique(index, return_inverse=True)
    pos = np.dstack([x, y, z]).reshape(-1, 3)[used].astype('<f4')
    nor = (n.reshape(-1, 3)[used] * 127).round().astype('i1')
    nor = np.pad(nor, ((0, 0), (0, 1)))
    info = np.stack([altitude, far], -1).reshape(-1, 2)[used]
    info = np.stack([info[:, 0], info[:, 1] / 2], 1).clip(0, 65535).astype('<u2')
    data = pos.tobytes() + nor.tobytes() + info.tobytes() + index.reshape(-1).astype('<u4').tobytes()
    (WORLD / 'alps.bin').write_bytes(data)
    (WORLD / 'alps.json').write_text(json.dumps(dict(vertices=len(pos), indices=int(index.size))))
    top = np.degrees(np.arctan(ang.max(1)))
    for name, bearing in (('Monviso', 313), ('Argentera', 219), ('Bisalta', 151), ('Nord', 0), ('Est', 90)):
        i = round(bearing / 360 * AZIMUTHS)
        print(f'{name:10} {top[max(0, i - 8):i + 9].max():.1f}°')
    print(len(pos), 'vertici', index.size // 3, 'triangoli', f'{len(data) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
