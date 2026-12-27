"""Parcheggi e arredo di strada dalla mappa reale → src/world/props-lots.ts.

Stalli lungo le corsie dei parcheggi, isole in testa alle file, siepi, muri, recinzioni,
cestini, fermate e tombini. Uso: tools/.venv/bin/python tools/world/lots.py
"""
import math, pathlib, random, sys

from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import build

AREA = build.PLAY.buffer(25)
STALL = (2.5, 4.8)            # larghezza, profondità
NODES = {'waste_basket': 'basket', 'bus_stop': 'stop', 'recycling': 'recycling', 'post_box': 'post', 'picnic_table': 'table',
         'drinking_water': 'water', 'charging_station': 'charger', 'street_cabinet': 'cabinet'}


def rect(cx, cz, ux, uz, w, d):
    """Rettangolo centrato, largo w lungo (ux, uz) e profondo d di traverso."""
    nx, nz = uz, -ux
    return Polygon([(cx + ux * a * w / 2 + nx * b * d / 2, cz + uz * a * w / 2 + nz * b * d / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def main():
    ways, nodes = build.load()
    rng = random.Random(7)
    lots, roads, aisles, built, lines = [], [], [], [], {'hedge': [], 'wall': [], 'fence': []}
    for pts, tags, _ in ways:
        shape = build.area(pts)
        line = LineString(pts)
        if tags.get('amenity') == 'parking' and tags.get('parking') != 'underground' and shape is not None and shape.intersects(AREA):
            lots.append(shape)
        if 'building' in tags and shape is not None:
            built.append(shape)
        kind = tags.get('highway')
        if kind in build.WIDTH and tags.get('area') != 'yes':
            roads.append((line, build.WIDTH[kind], kind))
            if kind == 'service':
                aisles.append(line)
        if tags.get('barrier') in lines and line.intersects(AREA):
            lines[tags['barrier']].append(line.intersection(AREA.buffer(20)))
    houses = unary_union(built)
    lanes = unary_union([l.buffer(w / 2 + .15) for l, w, _ in roads])
    paved = unary_union([l.buffer(w / 2) for l, w, _ in roads] + lots)

    stalls, islands, taken = [], [], []
    for lot in lots:
        free = lot.buffer(-.25).difference(lanes).difference(houses.buffer(3.4))
        for aisle in aisles:
            if not aisle.intersects(lot):
                continue
            pts = list(aisle.coords)
            for (ax, az), (bx, bz) in zip(pts, pts[1:]):
                long = math.hypot(bx - ax, bz - az)
                if long < 5:
                    continue
                ux, uz = (bx - ax) / long, (bz - az) / long
                for side in (1, -1):
                    nx, nz = uz * side, -ux * side
                    row, n = [], int(long // STALL[0])
                    start = (long - n * STALL[0]) / 2

                    def close(row):
                        if len(row) >= 5:
                            # In testa alle file lunghe un'isola con cordolo al posto dello stallo
                            for k in ([0, -1] if len(row) >= 8 else [0]):
                                islands.append(row.pop(k))
                        stalls.extend([(*s, len(row)) for s in row])

                    for i in range(n):
                        t = start + (i + .5) * STALL[0]
                        cx, cz = ax + ux * t + nx * (2.45 + STALL[1] / 2), az + uz * t + nz * (2.45 + STALL[1] / 2)
                        shape = rect(cx, cz, ux, uz, STALL[0] - .1, STALL[1] - .1)
                        if free.contains(shape) and not any(shape.intersects(o) for o in taken):
                            taken.append(shape)
                            row.append((cx, cz, math.atan2(nx, nz)))
                        else:
                            close(row)
                            row = []
                    close(row)

    # Tombini lungo le strade vere, un po' fuori dalla mezzeria
    holes = []
    for line, width, kind in roads:
        if kind == 'service' or not line.intersects(build.PLAY):
            continue
        for d in range(12, int(line.length), 38):
            p, q = line.interpolate(d), line.interpolate(d + 1)
            ux, uz = q.x - p.x, q.y - p.y
            point = Point(p.x + uz * width * .22, p.y - ux * width * .22)
            if build.PLAY.contains(point):
                holes.append((point.x, point.y))

    marks = []
    for p, tags, _ in nodes:
        name = NODES.get(tags.get('amenity') or tags.get('man_made') or tags.get('leisure')) or NODES.get(tags.get('highway'))
        if name and build.PLAY.contains(p) and not houses.buffer(.3).contains(p):
            # da che parte guarda: via dalla strada più vicina
            near = min(roads, key=lambda r: r[0].distance(p))[0]
            q = near.interpolate(near.project(p))
            marks.append((name, p.x, p.y, math.atan2(p.x - q.x, p.y - q.y)))

    def poly(line):
        out = []
        for part in getattr(line, 'geoms', [line]):
            if part.geom_type == 'LineString' and part.length > 1:
                out.append([round(v, 2) for xy in part.simplify(.15).coords for v in xy])
        return out

    r2 = lambda rows: '[' + ', '.join('[' + ', '.join(f'{v:.2f}'.rstrip('0').rstrip('.') if isinstance(v, float) else repr(v) for v in row) + ']' for row in rows) + ']'
    out = ['// Generato da tools/world/lots.py dalla mappa reale: non modificare a mano.', '',
           '/** Stalli: x, z, direzione verso il fondo dello stallo (radianti), auto in fila. */',
           f'export const STALLS: [number, number, number, number][] = {r2(stalls)};', '',
           '/** Isole con cordolo in testa alle file: x, z, direzione. */',
           f'export const ISLANDS: [number, number, number][] = {r2(islands)};', '',
           '/** Tombini: x, z. */',
           f'export const MANHOLES: [number, number][] = {r2(holes)};', '',
           '/** Arredo segnato sulla mappa: tipo, x, z, direzione. */',
           f"export const MARKS: [string, number, number, number][] = {r2(marks)};", '']
    for name, found in lines.items():
        rows = [p for line in found for p in poly(line)]
        out += [f'/** Linee di {name}: x, z, x, z… */', f'export const {name.upper()}S: number[][] = {r2(rows)};', '']
    (build.ROOT / 'src/world/props-lots.ts').write_text('\n'.join(out))
    print(len(stalls), 'stalli', len(islands), 'isole', len(holes), 'tombini', len(marks), 'segni', {k: len(v) for k, v in lines.items()})

    # Controllo a occhio
    from PIL import Image, ImageDraw
    x0, z0, x1, z1 = build.PLAY.bounds
    k = 3
    im = Image.new('RGB', (int((x1 - x0) * k), int((z1 - z0) * k)), '#222')
    g = ImageDraw.Draw(im)
    to = lambda pts: [((x - x0) * k, (z - z0) * k) for x, z in pts]
    for shape in build.polys(paved):
        g.polygon(to(shape.exterior.coords), fill='#444')
    for shape in built:
        g.polygon(to(shape.exterior.coords), fill='#864')
    for shape in taken:
        g.polygon(to(shape.exterior.coords), outline='#fff')
    for x, z, _ in islands:
        g.ellipse([(x - x0) * k - 3, (z - z0) * k - 3, (x - x0) * k + 3, (z - z0) * k + 3], fill='#4c4')
    for name, x, z, _ in marks:
        g.text(((x - x0) * k, (z - z0) * k), name[0], fill='#ff0')
    if len(sys.argv) > 1:
        im.save(sys.argv[1])


main()
