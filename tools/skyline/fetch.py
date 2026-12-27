"""Scarica una volta sola i dati altimetrici: riquadri Terrain Tiles attorno a Cuneo."""
import math, pathlib, urllib.request
from concurrent.futures import ThreadPoolExecutor

LAT, LON, ZOOM, RADIUS_KM = 44.3738, 7.5268, 10, 75
OUT = pathlib.Path(__file__).parent.parent / 'data' / 'dem'

def tile(lat, lon, z):
    n = 2 ** z
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
    return (lon + 180) / 360 * n, y * n

def fetch(job):
    z, x, y = job
    path = OUT / f'{z}_{x}_{y}.png'
    if path.exists():
        return
    url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
    with urllib.request.urlopen(url, timeout=60) as answer:
        path.write_bytes(answer.read())

def around(z, radius_km):
    dlat = radius_km / 110.574
    dlon = radius_km / (111.32 * math.cos(math.radians(LAT)))
    x0, y0 = tile(LAT + dlat, LON - dlon, z)
    x1, y1 = tile(LAT - dlat, LON + dlon, z)
    return [(z, x, y) for x in range(int(x0), int(x1) + 1) for y in range(int(y0), int(y1) + 1)]

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = around(ZOOM, RADIUS_KM) + around(14, 1.6)
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(fetch, jobs))
    print(len(jobs), 'riquadri')
