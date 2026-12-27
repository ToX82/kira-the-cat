"""Mappa reale → mondo di gioco.

Legge tools/data/osm.json e i riquadri altimetrici, scrive public/world/.
Coordinate: x verso est, z verso sud, metri, origine tra Lidl e In's.
Le scelte fatte a mano stanno in manual.py, così rigenerare non le cancella.
"""
import hashlib, json, math, pathlib, random, sys
from concurrent.futures import ProcessPoolExecutor

import mapbox_earcut as earcut
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import affinity, make_valid, set_precision
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import manual

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'world'
LAT0, LON0 = 44.3738, 7.5268
CENTRE, SIZE = (110.0, 320.0), 1400.0          # quadrato coperto dalle mappe del suolo (x, z)
X0, Z0 = CENTRE[0] - SIZE / 2, CENTRE[1] - SIZE / 2
REGION = box(X0, Z0, X0 + SIZE, Z0 + SIZE)
PLAY = box(-200, -220, 420, 860)
GREEN = PLAY.buffer(140).intersection(REGION)    # oltre, gli alberi non si distinguono
SDF_RANGE = 4.0
GRASS_MAX = 1.2
KERB = 0.11

WIDTH = dict(trunk=11, trunk_link=6, primary=11, primary_link=6, secondary=9, secondary_link=5, tertiary=8,
             unclassified=6.5, residential=6.5, service=4.6, pedestrian=5)
DIRT = dict(track=2.8, path=1.1)
PAVE = dict(footway=2.0, cycleway=2.4, steps=2.0)


def xz(p):
    return ((p['lon'] - LON0) * 111320 * math.cos(math.radians(LAT0)), -(p['lat'] - LAT0) * 110574)


def load():
    seen, ways, nodes = set(), [], []
    for e in json.loads((ROOT / 'tools/data/osm.json').read_text())['elements']:
        if (e['type'], e['id']) in seen:
            continue
        seen.add((e['type'], e['id']))
        tags = e.get('tags') or {}
        if e['type'] == 'node':
            nodes.append((Point(xz(e)), tags, e['id']))
        elif e['type'] == 'way':
            pts = [xz(p) for p in e.get('geometry', []) if p]
            if len(pts) > 1:
                ways.append((pts, tags, e['id']))
        else:
            for m in e.get('members', []):
                pts = [xz(p) for p in m.get('geometry') or [] if p]
                if m.get('role') == 'outer' and len(pts) > 3 and pts[0] == pts[-1]:
                    ways.append((pts, tags, e['id']))
    return ways, nodes


def polys(g):
    if g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    return [p for p in getattr(g, 'geoms', []) for p in polys(p)]


def area(pts):
    return make_valid(Polygon(pts)) if len(pts) > 3 and pts[0] == pts[-1] else None


# ---------------------------------------------------------------- terreno

def heights():
    """Quote a 5 m ricavate dai riquadri a zoom 14, molto levigate: la zona è una pianura inclinata."""
    z = 14
    n = 2 ** z
    dem = {}
    for path in (ROOT / 'tools/data/dem').glob(f'{z}_*.png'):
        _, tx, ty = map(int, path.stem.split('_'))
        a = np.asarray(Image.open(path).convert('RGB'), dtype=np.float64)
        dem[tx, ty] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    xs, ys = sorted({k[0] for k in dem}), sorted({k[1] for k in dem})
    mosaic = np.vstack([np.hstack([dem[x, y] for x in xs]) for y in ys])
    mosaic = ndimage.gaussian_filter(mosaic, 7)
    count = 281
    line = np.linspace(0, SIZE, count)
    lon = LON0 + (X0 + line) / (111320 * math.cos(math.radians(LAT0)))
    lat = LAT0 - (Z0 + line) / 110574
    px = ((lon + 180) / 360 * n - xs[0]) * 256
    py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - ys[0]) * 256
    grid = ndimage.map_coordinates(mosaic, np.meshgrid(py, px, indexing='ij'), order=1, mode='nearest')
    grid = ndimage.gaussian_filter(grid, 5)
    base = grid[round((0 - Z0) / 5), round((0 - X0) / 5)]
    return (grid - base).astype(np.float32), float(base)


# ---------------------------------------------------------------- mappe del suolo

def raster(shape, px):
    img = Image.new('L', (px, px), 0)
    draw = ImageDraw.Draw(img)
    k = px / SIZE
    to = lambda ring: [((x - X0) * k - .5, (z - Z0) * k - .5) for x, z in ring.coords]
    for p in polys(shape):
        draw.polygon(to(p.exterior), fill=255)
        for hole in p.interiors:
            draw.polygon(to(hole), fill=0)
    return np.asarray(img) > 0


def sdf(shape, px=4096):
    """Distanza dal bordo in 8 bit: 128 è il bordo, sopra è fuori. È il passo lento, quindi il risultato si conserva."""
    cache = ROOT / 'tools/data/cache' / f'{hashlib.sha1(shape.wkb + bytes(str((px, SIZE, X0, Z0, SDF_RANGE)), "ascii")).hexdigest()}.npy'
    if cache.exists():
        return np.load(cache)
    inside = raster(shape, px * 2)
    step = SIZE / (px * 2)
    d = ndimage.distance_transform_edt(~inside).astype(np.float32) - ndimage.distance_transform_edt(inside).astype(np.float32)
    d = ndimage.gaussian_filter(d, 1.2) * step
    d = d.reshape(px, 2, px, 2).mean((1, 3))
    out = np.clip(d / SDF_RANGE * 127 + 128, 0, 255).astype(np.uint8)
    cache.parent.mkdir(exist_ok=True)
    np.save(cache, out)
    return out


# ---------------------------------------------------------------- lastre e cordoli

class Mesh:
    """Poligoni estrusi, divisi in celle così il gioco disegna solo quelle visibili."""
    CELL = 100

    def __init__(self):
        self.cells = {}

    def add(self, shape, height, kind):
        shape = shape.intersection(REGION)
        for p in polys(shape):
            x0, z0, x1, z1 = p.bounds
            for cx in range(math.floor(x0 / self.CELL), math.floor(x1 / self.CELL) + 1):
                for cz in range(math.floor(z0 / self.CELL), math.floor(z1 / self.CELL) + 1):
                    cell = box(cx * self.CELL, cz * self.CELL, (cx + 1) * self.CELL, (cz + 1) * self.CELL)
                    for q in polys(p.intersection(cell)):
                        if q.area > .02:
                            self._extrude((cx, cz), q.segmentize(9), height, kind)

    def _extrude(self, key, p, h, kind):
        pos, nor, idx = self.cells.setdefault(key, ([], [], []))
        rings = [np.array(r.coords[:-1]) for r in (p.exterior, *p.interiors)]
        rings = [r for r in rings if len(r) > 2]
        flat = np.vstack(rings).astype(np.float64)
        ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
        base = len(pos)
        pos += [(x, h, z) for x, z in flat]
        nor += [(0, 127, 0, kind)] * len(flat)
        tri = earcut.triangulate_float64(flat, ends).reshape(-1, 3)
        for a, b, c in tri:
            (ax, az), (bx, bz), (cx, cz) = flat[a], flat[b], flat[c]
            up = (bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0
            idx += [base + a, base + b, base + c] if up else [base + a, base + c, base + b]
        for i, r in enumerate(rings):
            signed = np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])
            if (signed > 0) != (i == 0):
                r = r[::-1]
            for a, b in zip(r, np.roll(r, -1, 0)):
                d = b - a
                length = math.hypot(*d)
                if length < 1e-4:
                    continue
                n = (round(d[1] / length * 127), 0, round(-d[0] / length * 127), kind)
                k = len(pos)
                pos += [(a[0], h, a[1]), (b[0], h, b[1]), (b[0], -.25, b[1]), (a[0], -.25, a[1])]
                nor += [n] * 4
                idx += [k, k + 1, k + 2, k, k + 2, k + 3]

    def write(self, path):
        head, blobs, at = [], [], 0
        for key, (pos, nor, idx) in sorted(self.cells.items()):
            parts = (np.array(pos, '<f4').tobytes(), np.array(nor, 'i1').tobytes(), np.array(idx, '<u4').tobytes())
            head.append(dict(cell=key, vertices=len(pos), indices=len(idx), at=at))
            for b in parts:
                blobs.append(b)
                at += len(b)
        path.write_bytes(b''.join(blobs))
        return head


# ---------------------------------------------------------------- edifici

def storeys(tags, shape, rng, zones):
    """Le altezze mancano quasi ovunque sulla mappa: si stimano da tipo, pianta e contesto."""
    kind, size = tags['building'], shape.area
    if 'height' in tags:
        return float(tags['height'].split()[0]), None
    if 'building:levels' in tags:
        n = float(tags['building:levels'])
        return n * 3.1 + .6, n
    if kind == 'roof':
        return 4.6, None
    if kind in ('retail', 'supermarket', 'commercial') or zones['retail'].contains(shape.centroid):
        return (6.4 if size > 500 else 4.2), 1
    if kind in ('industrial', 'warehouse', 'garages', 'service') or size < 45:
        return (7.5 if size > 200 else 2.7), 1
    if zones['farmyard'].contains(shape.centroid):
        return rng.choice((5.6, 6.8)), 2
    if kind == 'church':
        return 13, None
    if zones['military'].contains(shape.centroid):
        return 3 * 3.6, 3
    if size < 230:
        n = rng.choice((2, 2, 2, 3))
    elif size > 2200:
        n = rng.choice((2, 3))
    else:
        n = rng.choice((4, 5, 5, 6)) if kind in ('apartments', 'residential') or size > 330 else rng.choice((3, 4))
    return n * 3.1 + .6, n


def front(shape, parking):
    """La facciata d'ingresso è il lato lungo che guarda il parcheggio."""
    ring = list(shape.exterior.coords)
    best, score = None, -1
    for a, b in zip(ring, ring[1:]):
        length = math.dist(a, b)
        if length < 6:
            continue
        nx, nz = (b[1] - a[1]) / length, -(b[0] - a[0]) / length
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if shape.contains(Point(mid[0] + nx * .3, mid[1] + nz * .3)):
            nx, nz = -nx, -nz
        near = parking.distance(Point(mid[0] + nx * 9, mid[1] + nz * 9))
        value = length / (1 + near)
        if value > score:
            best, score = [round(v, 2) for v in (*a, *b, nx, nz)], value
    return best


def buildings(ways, nodes, zones):
    out, shapes = [], []
    for pts, tags, ident in ways:
        if 'building' not in tags or tags['building'] in ('no', 'construction'):
            continue
        shape = area(pts)
        if shape is None or not polys(shape):
            continue
        shape = max(polys(shape), key=lambda p: p.area).simplify(.18)
        if shape.area < 9 or not REGION.contains(shape.centroid):
            continue
        rng = random.Random(ident)
        h, n = storeys(tags, shape, rng, zones)
        obb = shape.minimum_rotated_rectangle
        ring = list(Polygon(shape.exterior).normalize().exterior.coords)[:-1]
        if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) < 0:
            ring.reverse()
        use = 'canopy' if tags['building'] == 'roof' else \
            'shop' if tags['building'] in ('retail', 'supermarket') or zones['retail'].contains(shape.centroid) else \
            'farm' if zones['farmyard'].contains(shape.centroid) else \
            'shed' if n == 1 else 'barracks' if zones['military'].contains(shape.centroid) else \
            'house' if n and n <= 3 and shape.area < 260 else 'flats' if n else 'public'
        rect = shape.area / obb.area
        pitched = use in ('house', 'farm', 'barracks', 'flats') and rect > .8
        item = dict(id=ident, use=use, h=round(h, 2), n=n, p=[round(v, 2) for q in ring for v in q])
        if pitched:
            item['roof'] = [round(v, 2) for q in list(obb.exterior.coords)[:4] for v in q]
        out.append(item)
        shapes.append(shape)
    for name, x, z in manual.SIGNS:
        spot = Point(x, z)
        big = [i for i, s in enumerate(shapes) if s.area > 250]
        best = min(big, key=lambda i: shapes[i].distance(spot))
        out[best].update(sign=name, use='shop', h=6.6, n=1)
        out[best].pop('roof', None)
        out[best]['front'] = front(shapes[best], zones['parking'])
    return out, shapes


# ---------------------------------------------------------------- alberi

def scatter(shape, spacing, rng, jitter=.42):
    """Punti sparsi con distanza circa costante dentro una forma."""
    found = []
    for p in polys(shape):
        x0, z0, x1, z1 = p.bounds
        x = x0
        while x < x1:
            z = z0
            while z < z1:
                q = Point(x + rng.uniform(-jitter, jitter) * spacing, z + rng.uniform(-jitter, jitter) * spacing)
                if p.contains(q):
                    found.append(q)
                z += spacing
            x += spacing
    return found


def along(line, spacing):
    n = max(1, int(line.length // spacing))
    return [line.interpolate((i + .5) / n, normalized=True) for i in range(n)]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ways, nodes = load()
    rng = random.Random(4)

    zone = {}
    for pts, tags, _ in ways:
        shape = area(pts)
        if shape is None:
            continue
        for key in ('landuse', 'natural', 'leisure'):
            if key in tags:
                zone.setdefault(tags[key], []).append(shape)
        if tags.get('amenity') == 'parking' and tags.get('parking') != 'underground':
            zone.setdefault('parking', []).append(shape)
    zones = {k: unary_union(v) for k, v in zone.items()}
    empty = Polygon()
    get = lambda *keys: unary_union([zones.get(k, empty) for k in keys])

    built, shapes = buildings(ways, nodes, {k: get(k) for k in ('retail', 'farmyard', 'military', 'parking')})
    houses = unary_union(shapes)
    rural = get('farmland', 'orchard', 'meadow', 'farmyard', 'scrub', 'wood', 'forest')

    roads, dirt, walks, big, rails = [], [], [], [], []
    for pts, tags, _ in ways:
        line = LineString(pts)
        kind = tags.get('highway')
        hidden = tags.get('tunnel') in ('yes', 'culvert') or str(tags.get('layer', '0')).startswith('-')
        if tags.get('railway') == 'rail' and not hidden:
            rails.append(line)
        if not kind or hidden or tags.get('area') == 'yes':
            continue
        rough = tags.get('surface') in ('dirt', 'ground', 'gravel', 'compacted', 'fine_gravel', 'unpaved', 'grass')
        if kind in DIRT or (rough and kind in WIDTH):
            dirt.append(line.buffer(DIRT.get(kind, 3) / 2))
        elif kind in WIDTH:
            shape = line.buffer(WIDTH[kind] / 2)
            roads.append(shape)
            if kind not in ('service', 'pedestrian', 'trunk', 'trunk_link'):
                big.append(line.buffer(WIDTH[kind] / 2 + 1.9))
        elif kind in PAVE:
            walks.append((line, PAVE[kind]))

    paved = unary_union(roads + [get('parking').buffer(.01)]).buffer(1.2).buffer(-1.2)
    paved = paved.difference(houses).simplify(.06)
    side = unary_union(big).difference(rural.buffer(-2)).difference(get('parking'))
    paths = unary_union([line.buffer(w / 2) for line, w in walks])
    aprons = unary_union([s.buffer(1.1, join_style='mitre') for s, b in zip(shapes, built) if b['use'] in ('shop', 'flats', 'house', 'public')])
    slabs = unary_union([side, paths, aprons]).difference(paved).difference(houses)
    slabs = slabs.buffer(-.25).buffer(.25).simplify(.05)
    kerbs = paved.buffer(.15, join_style='mitre').difference(paved).difference(slabs).difference(houses)
    kerbs = kerbs.difference(rural.buffer(1))
    dirt = unary_union(dirt).difference(paved).difference(slabs)

    mesh = Mesh()
    mesh.add(slabs, KERB, 0)
    mesh.add(kerbs, KERB + .02, 1)
    cells = mesh.write(OUT / 'slabs.bin')

    with ProcessPoolExecutor(2) as pool:
        ground = np.dstack(list(pool.map(sdf, (paved, slabs, dirt))))
    Image.fromarray(ground).save(OUT / 'ground.png', optimize=True)

    # Vegetazione bassa: altezza dell'erba, terra nuda, selvatichezza (fiori, ciuffi)
    px = 2048
    grass = np.full((px, px), .10, np.float32)
    soil = np.zeros((px, px), np.float32)
    wild = np.full((px, px), .25, np.float32)

    def paint(shape, g, s, w):
        m = raster(shape, px)
        grass[m], soil[m], wild[m] = g, s, w

    paint(get('grass'), .11, 0, .3)
    paint(get('park', 'garden'), .16, 0, .6)
    paint(get('pitch', 'stadium', 'track'), .05, 0, 0)
    paint(get('orchard'), .26, .08, .7)
    paint(get('meadow'), .45, 0, .9)
    paint(get('farmland'), .34, .1, .7)
    paint(get('scrub', 'wood', 'forest'), .38, .18, .8)
    paint(get('construction', 'greenfield', 'brownfield'), .52, .1, 1)
    paint(get('farmyard'), .14, .45, .5)
    for shape, g, s, w in manual.GROUND:
        paint(shape, g, s, w)
    bald = raster(unary_union([houses, *(r.buffer(1.9) for r in rails)]), px)
    grass[bald] = 0
    soft = lambda a, k: ndimage.gaussian_filter(a, k)
    cover = np.dstack([soft(grass, .8) / GRASS_MAX, soft(soil, 1.5), soft(wild, 2)])
    Image.fromarray((np.clip(cover, 0, 1) * 255).astype(np.uint8)).save(OUT / 'cover.png', optimize=True)

    # Alberi e cespugli
    entries = [LineString([b['front'][:2], b['front'][2:4]]).buffer(16) for b in built if 'front' in b]
    blocked = unary_union([houses.buffer(1.6), *entries, paved.buffer(.5), *(r.buffer(4) for r in rails), manual.CLEAR])
    trees = []

    def plant(points, kind, lo, hi, room=None):
        for q in points:
            if GREEN.contains(q) and not (room or blocked).contains(q):
                trees.append([round(q.x, 2), round(q.y, 2), kind, round(rng.uniform(lo, hi), 2)])

    near = unary_union([houses, *entries])
    plant([p for p, t, _ in nodes if t.get('natural') == 'tree'], 'broad', .85, 1.2, near)
    hedges = []
    for pts, tags, _ in ways:
        line = LineString(pts)
        if tags.get('natural') == 'tree_row':
            plant(along(line, 7.5), 'broad', .8, 1.1, near)
        if tags.get('barrier') == 'hedge':
            hedges.append(line)
            plant(along(line, 1.3), 'bush', .7, .95, houses)
    woods = get('wood', 'forest', 'scrub')
    plant(scatter(woods, 6.2, rng), 'broad', .6, 1.15)
    plant(scatter(woods, 4.4, rng), 'bush', .6, 1.3)
    orchard = get('orchard')
    for p in polys(orchard):
        rows = affinity.rotate(p, manual.ORCHARD_ANGLE, origin=(0, 0))
        x0, z0, x1, z1 = rows.bounds
        pts = [Point(x0 + i * 4.6, z0 + j * 3.1) for i in range(int((x1 - x0) / 4.6)) for j in range(int((z1 - z0) / 3.1))]
        pts = [affinity.rotate(q, -manual.ORCHARD_ANGLE, origin=(0, 0)) for q in pts if rows.buffer(-1.5).contains(q)]
        plant(pts, 'apple', .85, 1.12)
    parks = get('park', 'garden', 'grass').difference(unary_union([slabs, get('pitch', 'parking')])).difference(get('military'))
    plant(scatter(parks, 17, rng), 'broad', .75, 1.25)
    yards = REGION.difference(unary_union([rural, parks, slabs, get('construction', 'military', 'parking', 'pitch', 'retail', 'recreation_ground')]))
    plant(scatter(yards, 15, rng), 'broad', .5, .85)
    plant(scatter(yards, 9, rng), 'bush', .5, .9)
    plant(manual.trees(), 'broad', .9, 1.2, houses)

    grid, base = heights()
    (OUT / 'heights.bin').write_bytes(grid.astype('<f4').tobytes())
    poles = [[round(p.x, 1), round(p.y, 1)] for p, t, _ in nodes if t.get('power') == 'tower' and REGION.contains(p)]
    world = dict(
        attribution='© OpenStreetMap contributors, ODbL 1.0',
        origin=[LAT0, LON0], altitude=round(base, 1), x0=X0, z0=Z0, size=SIZE,
        play=[-200, -220, 420, 860], sdfRange=SDF_RANGE, grassMax=GRASS_MAX, kerb=KERB, grid=int(math.sqrt(grid.size)),
        buildings=built, slabs=cells, poles=poles,
        rails=[[round(v, 2) for q in part.coords for v in q] for r in rails
               for part in (lambda g: getattr(g, 'geoms', [g]))(r.intersection(REGION)) if part.length > 5],
        trees={k: [t[:2] + t[3:] for t in trees if t[2] == k] for k in ('broad', 'apple', 'bush')},
    )
    (OUT / 'world.json').write_text(json.dumps(world, separators=(',', ':')))
    print('edifici', len(built), '| insegne', [(b['sign'], round(b['h'], 1)) for b in built if 'sign' in b])
    print('alberi', {k: len(v) for k, v in world['trees'].items()}, '| binari', len(world['rails']), '| tralicci', len(poles))
    print('dislivello', float(grid.min()), float(grid.max()), '| celle', len(cells), 'vertici', sum(c['vertices'] for c in cells))
    for f in sorted(OUT.iterdir()):
        print(f'{f.name:14}{f.stat().st_size / 1e6:7.2f} MB')


if __name__ == '__main__':
    main()
