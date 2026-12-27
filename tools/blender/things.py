# Oggetti di scena per gli eventi del gioco e per il paese: tesori, arredo, campagna, gru, statua, treno, mongolfiera, negozio.
# Uso: blender -b -P tools/blender/things.py   → public/models/things.glb e src/world/things.json
# Coordinate di lavoro come nel gioco: x laterale, y alto, z fronte. Metri. Le parti mobili sono nodi figli `oggetto__parte`.
# Per vertice: COLOR_0 (lineare) e _KIND = superficie (0 intonaco, 2 smalto, 5 coppo, 7 legno, 9 fogliame, 10 vetro)
#   +16 lucido, +32 acceso di notte, +64 acceso sempre.
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as K  # noqa: E402  (stessi attrezzi di modellazione degli oggetti dei parcheggi)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models', 'things.glb'))
SOLID = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'world', 'things.json'))
PLASTER, ENAMEL, TILE, WOOD, LEAF, GLASS = 0, 2, 5, 7, 9, 10
GLOSS, NIGHT, ALWAYS = 16, 32, 64
PI = math.pi
lin = K.lin

CREAM, CORAL, SAGE, APRICOT, SKY = lin('efe0c2'), lin('d9826a'), lin('97ab8a'), lin('eeb07c'), lin('8fb1c9')
TERRA, TERRA2, HONEY, WALNUT, STRAW = lin('c0714f'), lin('a85f43'), lin('b98b5a'), lin('7b5539'), lin('dcbd6e')
IRON, WHITE, LEMON, GREEN, GREEN2 = lin('3d6a55'), lin('f1e9d7'), lin('e6cc4c'), lin('5f8a4a'), lin('466f3c')
LAVENDER, PINK, YELLOW, BRONZE, STONE = lin('9684bd'), lin('e092a2'), lin('e6b531'), lin('a8804f'), lin('d9c9a9')
CARD, GOLD, WARM, SOIL, RED = lin('c4a67a'), lin('d7b04a'), lin('ffd08a'), lin('5b4433'), lin('b8463a')
BROWN, WATER, DARKIN, FLAME, WICKER = lin('5c4636'), lin('7fb0c4'), lin('3b2f2a'), lin('ffb04a'), lin('b98f55')


def shade_of(c, k):
    return tuple(min(1, v * k) for v in c)


def ball(c, r, n=8, m=None, s=(1, 1, 1)):
    """Sfera schiacciabile: n spicchi, m paralleli."""
    m = m or max(3, n // 2)
    prof = [(0, -r)] + [(math.sin(PI * i / m) * r, -math.cos(PI * i / m) * r) for i in range(1, m)] + [(0, r)]
    v, f = K.revolve(prof, n, (0, 0, 0), 'y')
    return [(c[0] + x * s[0], c[1] + y * s[1], c[2] + z * s[2]) for x, y, z in v], f


def cone(a, b, r, n=4):
    """Punta da un cerchio in a al vertice b."""
    A, B = Vector(a), Vector(b)
    d = (B - A).normalized()
    u = d.cross(Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))).normalized()
    w = d.cross(u)
    ring = [A + (u * math.cos(2 * PI * i / n) + w * math.sin(2 * PI * i / n)) * r for i in range(n)]
    return ring + [B], [(i, (i + 1) % n, n) for i in range(n)] + [tuple(range(n))]


def corners(c, s):
    return [(c[0] + i * s[0] / 2, c[1] + j * s[1] / 2, c[2] + k * s[2] / 2) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]


class T(K.Obj):
    """Un oggetto con i suoi solidi e le sue parti mobili."""

    def __init__(self, name, pivot=(0, 0, 0)):
        super().__init__(name)
        self.solids, self.kids, self.pivot = [], [], pivot
        self.fine = 2  # le forme tonde si disegnano con il doppio degli spicchi; i solidi restano semplici

    def kid(self, part, pivot):
        k = T(f'{self.name}__{part}', pivot)
        self.kids.append(k)
        return k

    def b(self, c, s, col, kind=ENAMEL, r=0.012, solid=False, seg=1):
        r = min(r, min(s) * 0.45)
        self.add(K.rbox(c, s, r, seg) if r > 0.002 else K.box(c, s), col, kind)
        if solid:
            self.solids.append(corners(c, s))

    def rev(self, prof, col, kind=ENAMEL, n=12, c=(0, 0, 0), solid=False, angle=50):
        """Profilo (raggio, quota) attorno alla verticale; col unico o funzione (anello, spicchio)."""
        k = self.fine if n >= 5 else 1
        geo = K.revolve(prof, n * k, c, 'y')
        cols = [col(i // (n * k), i % (n * k) // k) for i in range(len(geo[1]))] if callable(col) else col
        self.add(geo, cols, kind, angle, out=lambda p: (p[0] - c[0], 0.2 * (p[1] - c[1] - (prof[0][1] + prof[-1][1]) / 2), p[2] - c[2]))
        # solid: True = un solo pezzo convesso; oppure gli indici del profilo dove spezzarlo
        cuts = [0, len(prof) - 1] if solid is True else [0, *solid, len(prof) - 1] if solid else []
        for a, b in zip(cuts, cuts[1:]):
            part = prof[a:b + 1]
            self.solids.append([(c[0] + r * math.cos(2 * PI * j / n), c[1] + y, c[2] + r * math.sin(2 * PI * j / n)) for r, y in part if r > 1e-6 for j in range(n)]
                               + [(c[0], c[1] + y, c[2]) for r, y in part if r <= 1e-6])

    def tb(self, a, b, r, col, kind=ENAMEL, n=6, caps=True):
        self.add(K.tube(a, b, r, n * (self.fine if n >= 5 else 1), caps), col, kind, 70)

    def path(self, pts, r, col, kind=ENAMEL, n=5, solid=False):
        self.add(K.sweep(pts, K.ngon(r, n * (self.fine if n >= 5 else 1))), col, kind, 70)
        if solid:
            geo = K.sweep(pts, K.ngon(r, n))
            for i in range(len(pts) - 1):
                self.solids.append(geo[0][i * n:(i + 2) * n])

    def ball(self, c, r, col, kind=ENAMEL, n=8, s=(1, 1, 1), m=None, solid=False):
        k = self.fine if n >= 5 else 1
        self.add(ball(c, r, n * k, (m or max(3, n // 2)) * k if k > 1 else m, s), col, kind, 80, out=lambda p: (p[0] - c[0], p[1] - c[1], p[2] - c[2]))
        if solid:
            self.solids.append(ball(c, r, 8, 4, s)[0])

    def cone(self, a, b, r, col, kind=ENAMEL, n=4):
        self.add(cone(a, b, r, n), col, kind, 30)

    def sheet(self, rows, col, kind=PLASTER, angle=60):
        """Foglio sottile visibile dai due lati: righe di punti; col unico o funzione (riga, colonna)."""
        fs = []
        for flip in (False, True):
            vs = [[self.bm.verts.new(p) for p in row] for row in rows]
            for i in range(len(rows) - 1):
                for j in range(len(rows[0]) - 1):
                    q = [vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]]
                    f = self.bm.faces.new(q[::-1] if flip else q)
                    self.paint(f, col(i, j) if callable(col) else col, kind)
                    fs.append(f)
        self.crease(fs, angle)

    def hull(self, pts):
        self.solids.append(list(pts))

    def slab(self, x0, x1, y0, y1, z0, z1):
        self.solids.append([(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)])

    def count(self):
        return self.tris() + sum(k.count() for k in self.kids)

    def build(self, parent=None):
        n = self.count()
        px, py, pz = self.pivot
        for v in self.bm.verts:
            v.co = Vector((v.co.x - px, -(v.co.z - pz), v.co.y - py))
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = 0
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = (px, -pz, py)
        if parent:
            ob.parent = parent
        else:
            lo = [min(v.co[i] for v in self.bm.verts) for i in range(3)]
            hi = [max(v.co[i] for v in self.bm.verts) for i in range(3)]
            print(f'{self.name}: {n} tri, X {lo[0]:.2f}..{hi[0]:.2f} Y {lo[2]:.2f}..{hi[2]:.2f} Z {-hi[1]:.2f}..{-lo[1]:.2f}, '
                  f'{len(self.solids)} solidi, parti {[k.name.split("__")[1] for k in self.kids]}')
        self.bm.free()
        return [ob] + [o for k in self.kids for o in k.build(ob)]


THINGS = []


def thing(f):
    THINGS.append(f)
    return f


# ───────────────────────── tana e tesori ─────────────────────────

@thing
def scatolone():
    o = T('scatolone')
    w, d, h, t = 0.6, 0.45, 0.35, 0.012
    o.b((0, t / 2, 0), (w, t, d), CARD, PLASTER, 0.003, True)
    for sx in (-1, 1):
        o.b((sx * (w - t) / 2, h / 2, 0), (t, h, d), CARD, PLASTER, 0.003, True)
        # Falde piegate in fuori
        a = 0.55 + 0.25 * sx
        o.sheet([[(sx * w / 2, h, z), (sx * (w / 2 + 0.2 * math.cos(a)), h - 0.2 * math.sin(a), z)] for z in (-d / 2, d / 2)], lin('bf9862'))
    for sz in (-1, 1):
        o.b((0, h / 2, sz * (d - t) / 2), (w, h, t), lin('c19a63'), PLASTER, 0.003, True)
        a = 0.9 - 0.5 * sz
        o.sheet([[(x, h, sz * d / 2), (x, h - 0.15 * math.sin(a), sz * (d / 2 + 0.15 * math.cos(a)))] for x in (-w / 2, w / 2)], lin('bf9862'))
    # Copertina a pieghe morbide
    rows = [[(x, 0.035 + 0.02 * math.sin(x * 14 + z * 9) + 0.015 * math.cos(z * 17), z) for x in [-0.27 + 0.09 * i for i in range(7)]] for z in [-0.2 + 0.08 * j for j in range(6)]]
    o.sheet(rows, lambda i, j: CORAL if (i + j) % 2 else lin('e8b9a0'), PLASTER, 80)
    o.slab(-0.27, 0.27, 0, 0.05, -0.2, 0.2)
    return o


def lay(o, rx=0.0, rz=0.0, ry=0.0):
    """Corica l'oggetto (gradi attorno a x, poi z, poi y) e lo posa a terra."""
    m = Matrix.Rotation(math.radians(ry), 3, 'Y') @ Matrix.Rotation(math.radians(rz), 3, 'Z') @ Matrix.Rotation(math.radians(rx), 3, 'X')
    for v in o.bm.verts:
        v.co = m @ v.co
    low = min(v.co.y for v in o.bm.verts)
    for v in o.bm.verts:
        v.co.y -= low
    return o


@thing
def piuma():
    """Penna di colombaccio: rachide chiaro, barbe grigio-azzurre con gli spacchi, punta scura, piumino alla base."""
    o = T('piuma')
    n, L = 16, 0.2
    spine = [Vector((0.012 * math.sin(PI * i / n), 0.006 + 0.034 * math.sin(PI * i / n) ** 1.3, -L / 2 + L * i / n)) for i in range(n + 1)]
    o.path([tuple(p) for p in spine[:n]], 0.0022, lin('f4ecdc'), ENAMEL, 4)
    tone = lambda j: lin('66768e') if j >= n - 3 else lin('f3eee4') if j < 3 else (lin('a9bbd0'), lin('c9d5e2'))[(j // 2) % 2]
    for sx, wide, gaps in ((-1, 0.03, (6, 11)), (1, 0.021, (8,))):
        edge = []
        for i, p in enumerate(spine):
            t = i / n
            w = wide * min(1, (t + 0.02) * 5) ** 0.6 * min(1, (1.02 - t) * 3.2) ** 0.7 * (0 if i < 2 else 1)
            # Lo spacco: la barba si apre fin quasi al rachide
            if i in gaps:
                w *= 0.22
            edge.append((p.x + sx * w, p.y + 0.012 * (w / wide) ** 2 - 0.002, p.z + 0.016 * (w / wide)))
        mid = [tuple((Vector(e) + p) / 2 + Vector((0, 0.003, 0))) for e, p in zip(edge, spine)]
        o.sheet([[tuple(p) for p in spine], mid, edge], lambda i, j: shade_of(tone(j), 0.92 if i else 1), PLASTER, 60)
    # Piumino arruffato vicino al calamo
    for k in range(7):
        a, b = spine[2] + Vector((0, 0.001, 0.003 * k - 0.006)), Vector(((-1) ** k * (0.014 + 0.003 * (k % 3)), 0.012 + 0.004 * (k % 2), -0.012 + 0.006 * k))
        o.sheet([[tuple(a), tuple(a + b * 0.6 + Vector((0, 0.004, 0.004))), tuple(a + b)], [tuple(a + Vector((0, 0, 0.004))), tuple(a + b * 0.6 + Vector((0, 0.002, 0.009))), tuple(a + b + Vector((0, -0.002, 0.005)))]], WHITE, PLASTER, 60)
    return lay(o)


@thing
def tappo():
    """Tappo a corona: ventuno dentelli di latta, smalto rosso lucido, una stella color panna."""
    o = T('tappo')
    n, tin, red = 42, lin('c7cbcf'), lin('cf3b2e')
    ring = lambda hi, lo, y: [((hi if j % 2 == 0 else lo) * math.sin(2 * PI * j / n), y, (hi if j % 2 == 0 else lo) * math.cos(2 * PI * j / n)) for j in range(n)]
    o.add(K.loft([ring(0.0325, 0.0268, 0), ring(0.0305, 0.0266, 0.0045), ring(0.0272, 0.0272, 0.0088)], False, False), tin, ENAMEL + GLOSS, 24,
          out=lambda p: (p[0], 0.004, p[2]))
    o.rev([(0.0272, 0.0088), (0.026, 0.0106), (0.0235, 0.0114), (0, 0.0117)], lambda i, j: tin if i == 0 else red, ENAMEL + GLOSS, n, angle=50)
    star = [(0, 0.0123, 0)] + [((0.0185 if k % 2 == 0 else 0.0078) * math.sin(PI * k / 5), 0.0121, (0.0185 if k % 2 == 0 else 0.0078) * math.cos(PI * k / 5)) for k in range(10)]
    o.add((star, [(0, 1 + k, 1 + (k + 1) % 10) for k in range(10)]), lin('f6ecd2'), ENAMEL + GLOSS, 60, out=(0, 1, 0))
    # Sotto: la latta nuda e la guarnizione
    o.add((ring(0.0266, 0.0266, 0.0012)[::2], [tuple(range(n // 2))]), lin('b9a273'), ENAMEL + GLOSS, 60, out=(0, -1, 0))
    o.add(K.loft([ring(0.0325, 0.0268, 0), ring(0.0266, 0.0266, 0.0012)], False, False), lin('9c9388'), ENAMEL, 24, out=(0, -1, 0))
    return lay(o, rx=17, ry=20)


@thing
def scontrino():
    """Scontrino che si arriccia: carta bianca, righe di cifre grigie, il totale in grassetto, i capi strappati a zigzag."""
    o = T('scontrino')
    xs, m = [-0.04, -0.032, -0.02, -0.008, 0.004, 0.016, 0.028, 0.04], 30
    L = 0.26

    def at(i, k):
        t = k / m
        z = -L / 2 + L * t
        curl = 0.03 * (1 - math.cos(t * 9.5)) * (0.25 + t * 1.3)
        y = 0.004 + curl + 0.0025 * math.cos(xs[i] * 70)
        zig = 0.006 * (i % 2) if k == 0 else -0.006 * (i % 2) if k == m else 0
        return (xs[i], y, z + zig)

    ink, pale, paper = lin('6a6a70'), lin('9a9aa2'), lin('fbf8f0')

    def col(i, j):
        if j in (2, 3):
            return ink if 2 <= i <= 4 else paper          # intestazione
        if j == m - 5:
            return ink if 1 <= i <= 5 else paper          # totale
        if 5 <= j <= m - 8 and j % 2 == 1:
            wide = 2 + (j * 7) % 3
            return pale if (1 <= i <= wide or i == 5) else paper
        return paper
    o.sheet([[at(i, k) for k in range(m + 1)] for i in range(len(xs))], col, PLASTER, 80)
    return o


@thing
def ghianda():
    """Ghianda coricata: seme liscio color nocciola con la punta, cupola a scaglie, picciolo ricurvo."""
    o = T('ghianda')
    k = 1.3
    nut = [(0, -0.004), (0.002, -0.002), (0.006, 0.002), (0.0115, 0.01), (0.0138, 0.02), (0.0138, 0.03), (0.012, 0.035)]
    o.rev([(r * k, y * k) for r, y in nut], lambda i, j: lin('8a5a2c') if i < 2 else lin('c08a48') if j % 6 == 0 else lin('ad7636'), ENAMEL + GLOSS, 12, (0, 0.018, 0), angle=70)
    # Cupola: tre giri di scaglie sfalsate, rigonfie
    cup = [(0.0146, 0.03), (0.0162, 0.033), (0.0152, 0.036), (0.0158, 0.0385), (0.0135, 0.042), (0.0138, 0.0445), (0.009, 0.048), (0, 0.0495)]
    tones = (lin('6b4a30'), lin('83603f'), lin('5a3d28'))
    o.rev([(r * k, y * k) for r, y in cup], lambda i, j: tones[(i // 2 + j) % 3] if i % 2 == 0 else tones[(i // 2 + j + 1) % 3], WOOD, 12, (0, 0.018, 0), angle=30)
    o.path([(0, 0.018 + 0.049 * k, 0), (0.001, 0.018 + 0.056 * k, 0), (0.005, 0.018 + 0.061 * k, 0)], 0.0022, lin('5a3d28'), WOOD, 4)
    return lay(o, rx=-84, ry=25)


def ribbon(o, pts, wide, col, up=(0, 1, 0)):
    """Nastro lungo una linea: largo nel verso di `up`, larghezza per punto."""
    lo, hi = [], []
    for p, w in zip(pts, wide):
        lo.append(tuple(Vector(p) - Vector(up) * w / 2))
        hi.append(tuple(Vector(p) + Vector(up) * w / 2))
    o.sheet([lo, hi], col, ENAMEL + GLOSS, 80)


@thing
def nastro():
    """Un fiocco di raso rosso: due asole gonfie ritte sul bordo, il nodo, due code a terra col taglio a coda di rondine."""
    o = T('nastro')
    red, deep = lin('cc2f2a'), lin('a8221f')
    m = 32
    for sx in (-1, 1):
        # Asola coricata: il raso esce dal nodo in alto, gira in fondo e rientra da sotto; stretta al nodo, larga in fondo
        loop, wide = [], []
        for i in range(m + 1):
            a = PI * i / m
            loop.append((sx * (0.004 + 0.082 * math.sin(a) ** 0.8), 0.019 + 0.016 * math.cos(a) * (0.35 + 0.65 * math.sin(a) ** 0.5), 0.004 * math.sin(a)))
            wide.append(0.02 + 0.042 * math.sin(a) ** 0.7)
        ribbon(o, loop, wide, red, (0, 0, 1))
        # Coda: scende dal nodo e si stende a terra aprendosi, con un'onda
        lo, mi, hi = [], [], []
        for j in range(19):
            t = j / 18
            c = Vector((sx * (0.006 + 0.045 * t + 0.008 * math.sin(t * 5)), max(0.003, 0.016 - 0.05 * t) + 0.005 * math.sin(t * 9) * (t > 0.35), 0.014 + 0.095 * t))
            w = Vector((1, 0, -sx * 0.45)).normalized() * (0.009 + 0.008 * t)
            lo.append(tuple(c - w))
            hi.append(tuple(c + w))
            mi.append(tuple(c + Vector((0, 0.002, -0.022 if j == 18 else 0))))
        o.sheet([lo, mi, hi], red, ENAMEL + GLOSS, 80)
    o.b((0, 0.02, 0.002), (0.024, 0.034, 0.026), deep, ENAMEL + GLOSS, 0.01)
    o.b((0, 0.021, 0.002), (0.0245, 0.035, 0.012), red, ENAMEL + GLOSS, 0.006)
    return lay(o, rx=14)


@thing
def riccio():
    """Riccio di castagna: palla di aculei fitti giallo-verdi, aperto su un lato, e dentro la castagna lucida."""
    o = T('riccio')
    c, r = Vector((0, 0.045, 0)), 0.036
    gap = Vector((0.15, 0.5, 0.85)).normalized()
    o.ball(tuple(c), r, lin('76873c'), PLASTER, 12, m=7)
    g, n = (1 + 5 ** 0.5) / 2, 150
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n
        rho, th = math.sqrt(1 - y * y), 2 * PI * i / g
        d = Vector((rho * math.cos(th), y, rho * math.sin(th)))
        open_ = d.dot(gap)
        if open_ > 0.74:
            continue  # lo spacco da cui si vede la castagna
        # Gli aculei sull'orlo dello spacco si aprono in fuori
        d = (d - gap * 0.5 * max(0, open_ - 0.35)).normalized()
        tip = d + Vector((math.sin(i * 7.1), math.sin(i * 3.3), math.cos(i * 5.7))) * 0.22
        o.cone(tuple(c + d * r * 0.92), tuple(c + tip.normalized() * (r + 0.02 + 0.006 * (i % 3))), 0.0045, (lin('a3ad4e'), lin('8f9c44'), lin('c2bf63'))[i % 3], PLASTER, 3)
    # Il velluto chiaro dell'interno e la castagna con la sua punta
    o.ball(tuple(c + gap * 0.012), 0.027, lin('e4d6a4'), PLASTER, 10, m=5)
    nut = c + gap * 0.02
    o.ball(tuple(nut), 0.024, lin('6e3a1e'), ENAMEL + GLOSS, 12, (1, 0.92, 0.9), 6)
    o.ball(tuple(nut + gap * 0.012 + Vector((-0.008, 0.008, 0))), 0.008, lin('a8683a'), ENAMEL + GLOSS, 6, (1, 1, 0.5), 3)
    o.cone(tuple(nut + gap * 0.02), tuple(nut + gap * 0.034), 0.004, lin('d9c79a'), PLASTER, 4)
    return lay(o)


@thing
def mela():
    """Mela rossa e lucida: spalle larghe, guancia gialla, il riflesso, picciolo e foglia."""
    o = T('mela')
    k = 1.12
    prof = [(0, 0.007), (0.012, 0.002), (0.024, 0), (0.035, 0.008), (0.041, 0.022), (0.042, 0.038), (0.038, 0.052), (0.029, 0.062), (0.017, 0.066), (0.007, 0.062), (0, 0.057)]
    red, dark, blush = lin('cf3327'), lin('b3261f'), lin('df7436')

    def col(i, j):
        if j in (9, 10, 11) and 3 <= i <= 6:
            return blush if j == 10 and i in (4, 5) else lin('d5502e')
        return lin('c9a04a') if i >= 9 else dark if i <= 1 else red
    o.rev([(r * k, y * k) for r, y in prof], col, ENAMEL + GLOSS, 16, angle=80)
    # Il riflesso dipinto, come nei disegni
    o.ball((0.0235 * k, 0.05 * k, 0.0195 * k), 0.008 * k, lin('f3b9ae'), ENAMEL + GLOSS, 8, (0.5, 0.9, 0.9), 4)
    o.path([(0, 0.057 * k, 0), (0.002, 0.07 * k, 0), (0.008, 0.083 * k, 0.002)], 0.0028, BROWN, WOOD, 5)
    b = Vector((0.003, 0.074 * k, 0))
    d, s, up = Vector((-0.75, 0.42, 0.3)).normalized(), Vector((0.2, 0.1, 1)).normalized(), Vector((0.4, 0.9, -0.1)).normalized()
    rows = [[tuple(b + d * (0.05 * t) + s * (sg * 0.016 * math.sin(PI * t) ** 0.8) + up * (0.006 * abs(sg) - 0.012 * t * t)) for t in (0, 0.25, 0.55, 0.8, 1)] for sg in (-1, 0, 1)]
    o.sheet(rows, lambda i, j: lin('6da341') if i else lin('558a36'), PLASTER, 80)
    return o


@thing
def campanellino():
    """Sonaglio da collare: sfera d'oro lucida con la costa, il taglio a croce coi due fori, l'anellino."""
    o = T('campanellino')
    R = 0.023
    c = Vector((0, R, 0))
    gold, dark = lin('e2b53c'), lin('2e241c')
    o.ball(tuple(c), R, gold, ENAMEL + GLOSS, 16, m=10)
    o.rev([(R * 1.0, -0.0022), (R * 1.07, -0.001), (R * 1.07, 0.001), (R * 1.0, 0.0022)], lin('f0cc5c'), ENAMEL + GLOSS, 16, tuple(c + Vector((0, 0.003, 0))), angle=60)
    # Taglio a croce sulla metà di sotto, coi fori tondi in fondo ai bracci
    for turn in (0, PI / 2):
        arc = [c + Vector((math.sin(a) * math.cos(turn), -math.cos(a), math.sin(a) * math.sin(turn))) * (R * 1.012) for a in [math.radians(-68 + 136 * i / 10) for i in range(11)]]
        lo, hi = [], []
        for i, p in enumerate(arc):
            side = Vector((-math.sin(turn), 0, math.cos(turn))) * 0.0022
            lo.append(tuple(p - side))
            hi.append(tuple(p + side))
        o.add(K.loft([lo, hi], False, False, False), dark, ENAMEL, 80, out=lambda p: (p[0], p[1] - R, p[2]))
        for end in (arc[0], arc[-1]):
            d = (end - c).normalized()
            o.ball(tuple(c + d * (R * 0.94)), 0.0046, dark, ENAMEL, 7, m=4)
    # Occhiello e anello
    o.b((0, 2 * R + 0.002, 0), (0.008, 0.008, 0.004), gold, ENAMEL + GLOSS, 0.0015)
    o.path([(0, 2 * R + 0.013 + 0.0085 * math.sin(a), 0.0085 * math.cos(a)) for a in [2 * PI * i / 12 for i in range(12)]] + [(0, 2 * R + 0.013, 0.0085)], 0.0017, lin('cfd2d6'), ENAMEL + GLOSS, 5)
    return lay(o, rx=52, ry=-25)


@thing
def ciotola():
    o = T('ciotola')
    o.rev([(0.06, 0), (0.085, 0.01), (0.1, 0.05), (0.094, 0.052), (0.08, 0.02), (0, 0.016)], SKY, ENAMEL + GLOSS, 14, solid=True)
    o.rev([(0.084, 0.03), (0, 0.034)], WHITE, ENAMEL, 14)
    return o


# ───────────────────────── paese ─────────────────────────

@thing
def tavolino():
    o = T('tavolino')
    o.rev([(0, 0.7), (0.34, 0.7), (0.35, 0.715), (0.34, 0.73), (0, 0.73)], SAGE, ENAMEL + GLOSS, 16, solid=True)
    o.rev([(0.022, 0.03), (0.022, 0.7)], SAGE, ENAMEL + GLOSS, 8, solid=True)
    o.rev([(0.21, 0), (0.21, 0.015), (0.06, 0.035), (0.022, 0.07)], SAGE, ENAMEL + GLOSS, 12, solid=True)
    return o


@thing
def sedia():
    o = T('sedia')
    o.rev([(0, 0.44), (0.18, 0.44), (0.19, 0.452), (0.18, 0.465), (0, 0.465)], HONEY, WOOD, 12, solid=True)
    for sx in (-1, 1):
        o.path([(sx * 0.17, 0, 0.16), (sx * 0.14, 0.44, 0.12)], 0.011, SAGE, ENAMEL + GLOSS)
        o.path([(sx * 0.17, 0, -0.2), (sx * 0.15, 0.45, -0.15), (sx * 0.14, 0.78, -0.205), (sx * 0.12, 0.85, -0.215), (sx * 0.06, 0.885, -0.222), (0, 0.89, -0.225)], 0.011, SAGE, ENAMEL + GLOSS)
    for y in (0.6, 0.72):
        o.b((0, y, -0.18 - (y - 0.45) * 0.14), (0.27, 0.05, 0.012), HONEY, WOOD, 0.004)
    o.hull([(sx * 0.15, y, z) for sx in (-1, 1) for y, z in ((0.47, -0.165), (0.47, -0.14), (0.9, -0.235), (0.9, -0.212))])
    return o


@thing
def ombrellone():
    o = T('ombrellone')
    o.fine = 1  # tra una stecca e l'altra la tela è tesa
    n = 8
    o.rev([(0, 2.62), (0.02, 2.62), (0.35, 2.52), (1.0, 2.3), (1.45, 2.1), (1.45, 1.96), (1.43, 1.96), (1.43, 2.07), (1.0, 2.27), (0.35, 2.49), (0, 2.58)],
          lambda i, j: CORAL if j % 2 else CREAM, PLASTER, n, angle=25)
    o.fine = 2
    o.rev([(0.022, 0.1), (0.022, 2.66), (0, 2.7)], HONEY, WOOD, 6)
    for j in range(n):
        a = 2 * PI * (j + 0.5) / n
        o.tb((0.03 * math.cos(a), 1.75, 0.03 * math.sin(a)), (1.38 * math.cos(a), 2.07, 1.38 * math.sin(a)), 0.008, HONEY, WOOD, 3)
    o.rev([(0.28, 0), (0.28, 0.07), (0.1, 0.1), (0.04, 0.2)], TERRA, PLASTER, 12, solid=True)
    o.slab(-0.02, 0.02, 0.1, 2.0, -0.02, 0.02)
    return o


@thing
def panchina():
    o = T('panchina')
    for i in range(5):
        o.b((0, 0.44 - 0.004 * (i - 2) ** 2 + 0.016, -0.2 + i * 0.095), (1.6, 0.028, 0.08), HONEY, WOOD, 0.01)
    for i in range(3):
        o.b((0, 0.57 + i * 0.11, -0.27 - i * 0.03), (1.6, 0.085, 0.028), HONEY, WOOD, 0.01)
    for sx in (-1, 1):
        x = sx * 0.7
        o.path([(x, 0, 0.2), (x, 0.4, 0.21), (x, 0.44, 0.0), (x, 0.42, -0.24), (x, 0.9, -0.36)], 0.022, IRON, ENAMEL + GLOSS, 6, True)
        o.path([(x, 0, -0.34), (x, 0.42, -0.24)], 0.022, IRON, ENAMEL + GLOSS, 6, True)
        o.path([(x, 0.4, 0.21), (x, 0.62, 0.2), (x, 0.66, 0.1), (x, 0.64, -0.26)], 0.018, IRON, ENAMEL + GLOSS, 6, True)
    o.slab(-0.8, 0.8, 0.4, 0.47, -0.25, 0.23)
    o.hull([(sx * 0.8, y, z) for sx in (-1, 1) for y, z in ((0.5, -0.285), (0.5, -0.255), (0.833, -0.345), (0.833, -0.315))])
    return o


@thing
def fontanella():
    o = T('fontanella')
    o.rev([(0.17, 0), (0.17, 0.06), (0.12, 0.1), (0.1, 0.5), (0.11, 0.86), (0.14, 0.9), (0.14, 0.95), (0.09, 1.0), (0.05, 1.08), (0, 1.1)], IRON, ENAMEL + GLOSS, 12, solid=[3, 5])
    # Testa di gatto da cui esce l'acqua
    o.ball((0, 0.72, 0.11), 0.075, IRON, ENAMEL + GLOSS, 10, (1.1, 0.95, 0.7))
    for sx in (-1, 1):
        o.cone((sx * 0.05, 0.765, 0.11), (sx * 0.07, 0.835, 0.115), 0.028, IRON, ENAMEL + GLOSS, 4)
    o.tb((0, 0.7, 0.15), (0, 0.685, 0.22), 0.012, GOLD, ENAMEL + GLOSS, 6)
    o.kid('acqua', (0, 0.683, 0.22)).path([(0, 0.683, 0.22), (0, 0.6, 0.27), (0, 0.4, 0.3), (0, 0.2, 0.31)], 0.006, WATER, GLASS, 4)
    # Vasca di pietra chiara
    o.rev([(0.3, 0), (0.33, 0.04), (0.33, 0.2), (0.3, 0.22), (0.27, 0.2), (0.25, 0.1), (0, 0.1)], STONE, PLASTER, 14, (0, 0, 0.3), solid=True)
    o.rev([(0.26, 0.19), (0, 0.19)], WATER, GLASS, 14, (0, 0, 0.3))
    return o


def pot(o, r=0.24, h=0.4):
    o.rev([(r * 0.62, 0), (r * 0.66, 0.02), (r * 0.95, h - 0.07), (r * 1.04, h - 0.06), (r * 1.04, h), (r * 0.9, h), (r * 0.88, h - 0.05), (0, h - 0.05)], TERRA, PLASTER, 14, solid=True)
    o.rev([(r * 0.87, h - 0.035), (0, h - 0.03)], SOIL, LEAF, 10)


def lobes(c, r, n, seed, flat=0.85, squash=1.0):
    """Masse di una chioma: centri e raggi attorno a un cuore, più una in cima."""
    rnd = random.Random(seed)
    out = [(Vector(c), r * 0.66)]
    for i in range(n):
        a, e = 2 * PI * (i + rnd.random() * 0.5) / n, (rnd.random() - 0.3) * 1.2
        d = Vector((math.cos(a) * math.cos(e), math.sin(e) * flat * squash, math.sin(a) * math.cos(e)))
        out.append((Vector(c) + d * r * 0.52, r * (0.46 + 0.14 * rnd.random())))
    out.append((Vector(c) + Vector((0, r * 0.5 * squash, 0)), r * 0.5))
    return out


def skin(masses, count, seed, flat=0.85, low=-1.0):
    """Punti sparsi sulla buccia delle masse, dove nessun'altra li copre: posizione, verso fuori, quota da 0 a 1."""
    rnd = random.Random(seed * 31 + 7)
    lo = min(p.y - q * flat for p, q in masses)
    hi = max(p.y + q * flat for p, q in masses)
    out = []
    while len(out) < count:
        p, q = masses[rnd.randrange(len(masses))]
        u, a = rnd.uniform(low, 1), rnd.uniform(0, 2 * PI)
        w = math.sqrt(1 - u * u)
        d = Vector((w * math.cos(a), u, w * math.sin(a)))
        at = p + Vector((d.x, d.y * flat, d.z)) * q
        if any(((at - p2).x ** 2 + ((at - p2).y / flat) ** 2 + (at - p2).z ** 2) < (q2 * 0.97) ** 2 for p2, q2 in masses if p2 is not p):
            continue
        out.append((at, Vector((d.x, d.y / flat, d.z)).normalized(), (at.y - lo) / (hi - lo)))
    return out


def foliage(o, masses, count, seed, long, wide, tones, core, flat=0.85, lift=0.25, droop=0.18, low=-1.0):
    """Chioma soffice: masse lisce e scure dentro, e sopra tante foglioline piegate lungo la nervatura, più chiare in alto."""
    for p, q in masses:
        o.ball(tuple(p), q * 0.93, core, PLASTER, 10, (1, flat, 1), 5)
    rnd = random.Random(seed)
    vs, fs, cols = [], [], []
    centre = sum((p for p, _ in masses), Vector()) / len(masses)
    for at, out, high in skin(masses, count, seed, flat, low):
        t = out.cross(Vector((0, 1, 0)))
        t = t.normalized() if t.length > 0.05 else Vector((1, 0, 0))
        a = rnd.uniform(0, 2 * PI)
        along = (t * math.cos(a) + out.cross(t) * math.sin(a)) + out * rnd.uniform(0.08, 0.34) + Vector((0, lift, 0))
        d = along.normalized()
        s = d.cross(out).normalized()
        n = s.cross(d)
        L, W = long * rnd.uniform(0.75, 1.25), wide * rnd.uniform(0.8, 1.2)
        b = at - d * L * 0.35 + out * 0.004
        k = len(vs)
        # Ovale appuntito, appena a cucchiaio: la punta e il picciolo scendono verso la chioma
        vs += [b - n * L * droop * 0.5, b + d * L * 0.3 - s * W * 0.45, b + d * L * 0.68 - s * W * 0.4, b + d * L - n * L * droop, b + d * L * 0.68 + s * W * 0.4, b + d * L * 0.3 + s * W * 0.45]
        fs += [(k, k + 1, k + 5), (k + 1, k + 4, k + 5), (k + 1, k + 2, k + 4), (k + 2, k + 3, k + 4)]
        tone = tones[min(len(tones) - 1, int((high * 0.75 + rnd.random() * 0.4) * len(tones)))]
        v = rnd.uniform(0.92, 1.08)
        cols += [tuple(x * v for x in tone)] * 4
    o.add((vs, fs), cols, PLASTER, 50, out=lambda p: tuple(Vector(p) - centre))


@thing
def vaso_limone():
    """Alberello di limone in un coccio: chioma tonda di foglie lucenti e limoni che pendono."""
    o = T('vaso_limone')
    pot(o)
    o.path([(0, 0.35, 0), (0.025, 0.6, 0.01), (-0.01, 0.85, -0.005), (0.005, 1.08, 0)], 0.024, lin('7a5b3e'), WOOD, 7)
    for a in (0.4, 2.5, 4.6):
        o.path([(0, 0.98, 0), (0.12 * math.cos(a), 1.13, 0.12 * math.sin(a))], 0.012, lin('7a5b3e'), WOOD, 5)
    masses = lobes((0, 1.27, 0), 0.43, 7, 1)
    foliage(o, masses, 420, 1, 0.125, 0.07, [lin('3f7a36'), lin('4f8e3a'), lin('62a242'), lin('79b44c'), lin('93c458')], lin('376b30'))
    rnd = random.Random(5)
    spots = [s for s in skin(masses, 80, 9) if s[2] < 0.78][:15]
    for at, out, _ in spots:
        p = at + out * 0.03 - Vector((0, 0.02, 0))
        tone = lin('f4d138') if rnd.random() < 0.8 else lin('e3d552')
        o.ball(tuple(p), 0.04, tone, ENAMEL + GLOSS, 9, (0.86, 1.22, 0.86), 6)
        o.cone(tuple(p - Vector((0, 0.044, 0))), tuple(p - Vector((0, 0.06, 0))), 0.012, tone, ENAMEL + GLOSS, 6)
    return o


def blossom(o, at, out, r, petal, heart, turn=0.0):
    """Fiore a cinque petali tondi, appena a coppa, col cuore chiaro."""
    t = out.cross(Vector((0, 1, 0)))
    t = t.normalized() if t.length > 0.05 else Vector((1, 0, 0))
    s = out.cross(t)
    vs, fs = [at + out * r * 0.12], []
    for k in range(5):
        a = turn + 2 * PI * k / 5
        for da, rr, up in ((-0.5, 0.62, 0.2), (-0.3, 1.0, 0.36), (0.3, 1.0, 0.36), (0.5, 0.62, 0.2)):
            vs.append(at + (t * math.cos(a + da) + s * math.sin(a + da)) * r * rr + out * r * up)
        i = 1 + k * 4
        fs += [(0, i, i + 1), (0, i + 1, i + 2), (0, i + 2, i + 3)]
    o.add((vs, fs), [petal, shade_of(petal, 1.12), petal] * 5, PLASTER, 70, out=tuple(out))
    o.cone(tuple(at + out * r * 0.1), tuple(at + out * r * 0.42), r * 0.2, heart, PLASTER, 3)


@thing
def vaso_oleandro():
    """Oleandro in vaso: cespo slanciato di foglie a lancia e mazzetti di fiori rosa in cima ai rami."""
    o = T('vaso_oleandro')
    pot(o, 0.27, 0.45)
    for a in (0, 2.1, 4.2):
        o.path([(0.03 * math.cos(a), 0.4, 0.03 * math.sin(a)), (0.1 * math.cos(a), 0.7, 0.1 * math.sin(a)), (0.16 * math.cos(a), 1.0, 0.16 * math.sin(a))], 0.015, lin('6a5a40'), WOOD, 5)
    masses = lobes((0, 1.25, 0), 0.5, 8, 2, 1.05, 1.0)
    foliage(o, masses, 460, 2, 0.17, 0.05, [lin('3f7046'), lin('4b804c'), lin('5c9356'), lin('72a662'), lin('88b670')], lin('35603c'), 1.05, 0.45, 0.1)
    rnd = random.Random(8)
    spots = [s for s in skin(masses, 80, 4, 1.05) if s[2] > 0.25][:18]
    for at, out, _ in spots:
        # Un mazzetto: un fiore al centro e tre o quattro attorno, più qualche bocciolo
        t = out.cross(Vector((0, 1, 0))).normalized() if abs(out.y) < 0.95 else Vector((1, 0, 0))
        s = out.cross(t)
        for k in range(5):
            a, off = 2 * PI * k / 4 + rnd.random(), 0 if k == 4 else 0.055
            d = (out + (t * math.cos(a) + s * math.sin(a)) * off * 9).normalized()
            p = at + out * 0.03 + (t * math.cos(a) + s * math.sin(a)) * off
            blossom(o, p, d, 0.048, (lin('ef86a2'), lin('f5a3b8'), lin('e56f92'))[k % 3], lin('fbe3a2'), rnd.random() * 2)
    return o


@thing
def vaso_lavanda():
    """Lavanda in un coccio basso: cuscino grigio-verde di foglie sottili e tante spighe viola a piccoli verticilli."""
    o = T('vaso_lavanda')
    pot(o, 0.2, 0.28)
    c = Vector((0, 0.36, 0))
    masses = [(c, 0.2)] + [(c + Vector((0.09 * math.cos(a), 0.01, 0.09 * math.sin(a))), 0.15) for a in (0.3, 1.9, 3.4, 5.0)]
    foliage(o, masses, 260, 3, 0.11, 0.024, [lin('6a8a70'), lin('7a9a7c'), lin('8fae8c'), lin('a5c09c')], lin('5f7e66'), 0.62, 0.9, 0.05, -0.2)
    rnd = random.Random(11)
    for i in range(46):
        a, k = i * 2.39996, 0.1 + 0.85 * math.sqrt((i + 0.5) / 46)
        d = Vector((math.cos(a) * k, 1.3 - k * 0.62, math.sin(a) * k)).normalized()
        base, tip = c + d * 0.13, c + d * (0.33 + 0.07 * rnd.random())
        bend = Vector((rnd.uniform(-1, 1), 0, rnd.uniform(-1, 1))) * 0.015
        o.tb(tuple(base), tuple(tip + bend), 0.0028, lin('86a586'), PLASTER, 3, False)
        tone = (lin('8f76c8'), lin('a58fd8'), lin('7a62b4'))[i % 3]
        for w in range(4):
            # Verticilli: grani che si stringono verso la punta, quello più alto più chiaro
            q = 0.014 * (1 - 0.15 * w) * (0.8 if w == 0 else 1)
            o.ball(tuple(tip + bend + d * (0.012 + 0.022 * w)), q, shade_of(tone, 1 + 0.07 * w), PLASTER, 4, (1, 1.15, 1), 2)
    return o


@thing
def pergola():
    o = T('pergola')
    for sx in (-1, 1):
        for sz in (-1, 1):
            o.b((sx * 1.9, 1.2, sz * 1.4), (0.12, 2.4, 0.12), HONEY, WOOD, 0.015, True)
            o.b((sx * 1.9, 0.06, sz * 1.4), (0.2, 0.12, 0.2), STONE, PLASTER, 0.02)
    for sz in (-1, 1):
        o.b((0, 2.46, sz * 1.4), (4.3, 0.12, 0.09), HONEY, WOOD, 0.015)
    for i in range(8):
        o.b((-1.89 + i * 0.54, 2.57, 0), (0.07, 0.1, 3.3), WALNUT if i % 2 else HONEY, WOOD, 0.012)
    # Vite: tralcio su un pilastro e masse di foglie sopra
    o.path([(-1.83, 0.1, 1.33), (-1.8, 0.9, 1.46), (-1.86, 1.7, 1.34), (-1.6, 2.6, 1.2), (-0.8, 2.66, 0.9), (0.2, 2.66, 0.2)], 0.022, lin('6a5a40'), WOOD, 5)
    spots = [(-1.7, 1.2, 0.55), (-1.0, 0.8, 0.6), (-0.3, 0.3, 0.55), (-1.4, 0.2, 0.5), (0.5, 0.7, 0.5), (0.3, -0.5, 0.55), (-0.7, -0.6, 0.5), (1.2, 0.1, 0.45),
             (1.3, -1.0, 0.55), (-1.7, -0.9, 0.45), (-2.0, 1.45, 0.4), (-1.2, 1.55, 0.38), (1.9, -1.4, 0.36), (0.9, -1.5, 0.34), (-0.2, 1.5, 0.3), (1.8, 0.9, 0.36)]
    # Foglie larghe di vite: un tetto basso sopra i travetti, ciuffi che ricadono dai bordi
    tones = [GREEN2, GREEN, lin('6f9a4a'), lin('86ab52'), lin('9dbb60')]
    foliage(o, [(Vector((x, 2.72, z)), r) for x, z, r in spots[:10]], 620, 5, 0.17, 0.16, tones, lin('3d6234'), 0.42, 0.12, 0.22)
    foliage(o, [(Vector((x, 2.56, z)), r) for x, z, r in spots[10:]], 260, 6, 0.16, 0.15, tones, lin('3d6234'), 0.8, -0.1, 0.25)
    # Grappoli maturi, è settembre: larghi in alto, un acino in punta
    rnd = random.Random(12)
    for x, z in ((-1.5, 0.7), (-0.75, -0.35), (0.1, 0.85), (0.75, 0.1), (1.35, -0.75), (-1.35, -1.0), (0.35, -1.05), (1.6, 0.6)):
        for row, (many, wide) in enumerate(((5, 0.05), (5, 0.045), (3, 0.03), (1, 0))):
            for k in range(many):
                a = 2 * PI * k / many + row
                o.ball((x + wide * math.cos(a), 2.44 - row * 0.05, z + wide * math.sin(a)), 0.034, shade_of(lin('7a5a9c'), rnd.uniform(0.85, 1.2)), ENAMEL + GLOSS, 5, m=3)
    return o


@thing
def lucine():
    o = T('lucine')
    n, L, sag = 24, 6.0, 0.55
    wire = [(-L / 2 + L * i / n, -sag * (1 - (2 * i / n - 1) ** 2), 0) for i in range(n + 1)]
    o.path(wire, 0.006, BROWN, ENAMEL, 3)
    for i in range(1, n, 2):
        x, y, _ = wire[i]
        o.tb((x, y, 0), (x, y - 0.05, 0), 0.012, BROWN, ENAMEL, 4)
        o.ball((x, y - 0.09, 0), 0.04, WARM, ENAMEL + NIGHT, 6, (1, 1.2, 1), 3)
    return o


def apples(o, x0, x1, z0, z1, y, r=0.052, tones=(RED, lin('d8b04a'), lin('c4573d'), lin('a9b84f'))):
    i, z, row = 0, z0 + r, 0
    while z < z1 - r * 0.5:
        x = x0 + r + (r if row % 2 else 0)
        while x < x1 - r * 0.5:
            o.ball((x, y + 0.01 * math.sin(i * 2.3), z), r, tones[(i * 7 + row) % len(tones)], ENAMEL + GLOSS, 6, (1, 0.9, 1), 3)
            x += r * 2.05
            i += 1
        z += r * 1.8
        row += 1


@thing
def cassetta_mele():
    o = T('cassetta_mele')
    w, d, h = 0.5, 0.32, 0.24
    o.b((0, 0.01, 0), (w, 0.02, d), HONEY, WOOD, 0.004)
    for sz in (-1, 1):
        for y in (0.06, 0.15, 0.215):
            o.b((0, y, sz * (d / 2 - 0.006)), (w, 0.05 if y < 0.2 else 0.04, 0.012), HONEY if y != 0.15 else lin('c79a66'), WOOD, 0.004)
    for sx in (-1, 1):
        for y in (0.06, 0.15):
            o.b((sx * (w / 2 - 0.006), y, 0), (0.012, 0.07, d), lin('ad8050'), WOOD, 0.004)
        for sz in (-1, 1):
            o.b((sx * (w / 2 - 0.02), h / 2, sz * (d / 2 - 0.02)), (0.028, h, 0.028), WALNUT, WOOD, 0.004)
    apples(o, -w / 2 + 0.02, w / 2 - 0.02, -d / 2 + 0.02, d / 2 - 0.02, 0.19)
    o.slab(-w / 2, w / 2, 0, 0.225, -d / 2, d / 2)
    return o


def spoked(o, c, r, col=CREAM, n=10, half=0.025, tyre=BROWN):
    """Ruota a raggi nel piano y–z."""
    ring = [(c[0], c[1] + r * math.sin(2 * PI * i / 18), c[2] + r * math.cos(2 * PI * i / 18)) for i in range(18)]
    o.add(K.sweep(ring, K.ngon(half, 5), closed=True), tyre, ENAMEL, 70)
    for i in range(n):
        a = 2 * PI * i / n
        o.tb((c[0], c[1], c[2]), (c[0], c[1] + (r - half) * math.sin(a), c[2] + (r - half) * math.cos(a)), 0.012, col, ENAMEL + GLOSS, 3, False)
    o.tb((c[0] - half * 1.6, c[1], c[2]), (c[0] + half * 1.6, c[1], c[2]), 0.05, col, ENAMEL + GLOSS, 8)
    o.hull([(c[0] + s * half, c[1] + r * math.sin(2 * PI * i / 10), c[2] + r * math.cos(2 * PI * i / 10)) for s in (-1, 1) for i in range(10)])


@thing
def carretto():
    o = T('carretto')
    o.b((0, 0.75, 0), (0.95, 0.6, 1.5), CREAM, ENAMEL + GLOSS, 0.06, True, 2)
    for z in (-0.45, 0, 0.45):
        o.b((0, 0.62, z), (0.965, 0.3, 0.2), CORAL, ENAMEL + GLOSS, 0.006)
        o.rev([(0.17, 1.05), (0.16, 1.09), (0.09, 1.13), (0.02, 1.14), (0.02, 1.17), (0, 1.175)], lin('e2c074'), ENAMEL + GLOSS, 10, (0, 0, z), solid=True)
    o.b((0, 1.045, 0), (0.99, 0.03, 1.54), HONEY, WOOD, 0.012)
    for sx in (-1, 1):
        spoked(o, (sx * 0.52, 0.42, -0.2), 0.42)
        for sz in (-1, 1):
            o.tb((sx * 0.44, 1.05, sz * 0.7), (sx * 0.44, 2.0, sz * 0.7), 0.014, CREAM, ENAMEL + GLOSS, 5)
            o.slab(sx * 0.44 - 0.012, sx * 0.44 + 0.012, 1.05, 2.0, sz * 0.7 - 0.012, sz * 0.7 + 0.012)
        o.path([(sx * 0.3, 0.9, -0.75), (sx * 0.3, 0.98, -1.1)], 0.016, HONEY, WOOD, 5)
    o.tb((-0.36, 0.98, -1.1), (0.36, 0.98, -1.1), 0.02, HONEY, WOOD, 6)
    o.tb((0, 0.45, 0.62), (0, 0.16, 0.66), 0.02, CREAM, ENAMEL + GLOSS, 5)
    spoked(o, (0, 0.16, 0.66), 0.16, CREAM, 6, 0.02)
    # Tettuccio a righe con la balza
    n = 10
    o.hull([(x, 2.0 + 0.16 * (1 - (x / 0.56) ** 2), z) for x in (-0.56, -0.4, -0.2, 0, 0.2, 0.4, 0.56) for z in (-0.85, 0.85)] + [(sx * 0.57, 1.88, z) for sx in (-1, 1) for z in (-0.85, 0.85)])
    for i in range(n):
        z0, z1 = -0.85 + 1.7 * i / n, -0.85 + 1.7 * (i + 1) / n
        c = CORAL if i % 2 else CREAM
        arch = lambda z: [(x, 2.0 + 0.16 * (1 - (x / 0.56) ** 2), z) for x in (-0.56, -0.4, -0.2, 0, 0.2, 0.4, 0.56)]
        o.sheet([arch(z0), arch(z1)], c, PLASTER, 70)
        for sx in (-1, 1):
            o.sheet([[(sx * 0.56, 2.0, z0), (sx * 0.56, 2.0, z1)], [(sx * 0.57, 1.88, z0), (sx * 0.57, 1.86 if i % 2 else 1.9, z1)]], c, PLASTER)
    return o


# ───────────────────────── campagna ─────────────────────────

@thing
def balla():
    o = T('balla')
    r, w, n = 0.7, 1.2, 40
    ring = lambda rr, x: [(x, r + rr * math.sin(2 * PI * i / n), rr * math.cos(2 * PI * i / n)) for i in range(n)]
    xs = [-w / 2 + w * i / 6 for i in range(7)]
    rings = [ring(r * 0.2, -w / 2 + 0.02), ring(r * 0.6, -w / 2), ring(r * 0.95, -w / 2 + 0.02)] + [ring(r * (1 - 0.012 * (i % 2)), x) for i, x in enumerate(xs)] + \
            [ring(r * 0.95, w / 2 - 0.02), ring(r * 0.6, w / 2), ring(r * 0.2, w / 2 - 0.02)]
    geo = K.loft(rings)
    tones = [STRAW, lin('d6b767'), lin('e0c476'), lin('d2b260')]
    o.add(geo, [tones[((i // n) * 3 + (i % n) // 10) % 4] for i in range(len(geo[1]))], LEAF, 50)
    m = 12
    o.hull([(sx * w / 2, r + r * math.sin(2 * PI * i / m), r * math.cos(2 * PI * i / m)) for sx in (-1, 1) for i in range(m)])
    return o


def gable(o, w, d, y, rise, over, col, kind=TILE, t=0.05, solid=True):
    """Tetto a due falde con colmo lungo z."""
    a, b = w / 2 + over, d / 2 + over
    for sx in (-1, 1):
        pts = [(sx * a, y, -b), (sx * a, y, b), (0, y + rise, b), (0, y + rise, -b)]
        up = [(x, yy + t, z) for x, yy, z in pts]
        o.add((pts + up, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7)]), col, kind, 20)
    o.tb((0, y + rise + t, -b - 0.01), (0, y + rise + t, b + 0.01), 0.035, col, kind, 6)
    if solid:
        o.hull([(sx * a, y, sz * b) for sx in (-1, 1) for sz in (-1, 1)] + [(0, y + rise + t, sz * b) for sz in (-1, 1)] + [(sx * a, y + t, sz * b) for sx in (-1, 1) for sz in (-1, 1)])


@thing
def cuccia():
    o = T('cuccia')
    w, d, h = 0.8, 1.0, 0.6
    o.b((0, h / 2 + 0.04, 0), (w, h, d), HONEY, WOOD, 0.02, True)
    o.b((0, 0.03, 0), (w + 0.08, 0.06, d + 0.08), WALNUT, WOOD, 0.015, True)
    for i in range(1, 6):
        o.b((0, 0.04 + i * 0.1, d / 2 + 0.002), (w - 0.02, 0.006, 0.006), lin('a67c4e'), WOOD, 0)
    # Porta ad arco: un vano scuro
    arc = [(0.2 * math.cos(PI * i / 8), 0.36 + 0.2 * math.sin(PI * i / 8), d / 2 + 0.012) for i in range(9)]
    o.add(([(0.2, 0.07, d / 2 + 0.012)] + arc + [(-0.2, 0.07, d / 2 + 0.012)], [tuple(range(11))]), DARKIN, PLASTER, out=(0, 0, 1))
    o.path([(0.21, 0.07, d / 2 + 0.014)] + [(x * 1.05, y + 0.005, z + 0.002) for x, y, z in arc] + [(-0.21, 0.07, d / 2 + 0.014)], 0.014, WALNUT, WOOD, 4)
    # Timpani
    for sz in (-1, 1):
        o.add(([(-w / 2, h + 0.03, sz * d / 2), (w / 2, h + 0.03, sz * d / 2), (0, h + 0.33, sz * d / 2)], [(0, 1, 2)]), HONEY, WOOD, out=(0, 0, sz))
    gable(o, w, d, h + 0.02, 0.33, 0.1, CORAL, WOOD)
    return o


@thing
def pollaio():
    o = T('pollaio')
    w, d, y0, h = 1.3, 0.9, 0.5, 0.65
    for sx in (-1, 1):
        for sz in (-1, 1):
            o.b((sx * (w / 2 - 0.05), y0 / 2, sz * (d / 2 - 0.05)), (0.07, y0, 0.07), WALNUT, WOOD, 0.01, True)
    o.b((0, y0 + h / 2, 0), (w, h, d), lin('c99a6a'), WOOD, 0.02, True)
    for i in range(1, 6):
        o.b((0, y0 + i * 0.11, d / 2 + 0.002), (w - 0.02, 0.006, 0.006), lin('a67c4e'), WOOD, 0)
    o.add(([(0.25, y0 + 0.02, d / 2 + 0.012), (0.55, y0 + 0.02, d / 2 + 0.012), (0.55, y0 + 0.34, d / 2 + 0.012), (0.4, y0 + 0.42, d / 2 + 0.012), (0.25, y0 + 0.34, d / 2 + 0.012)], [(0, 1, 2, 3, 4)]), DARKIN, PLASTER, out=(0, 0, 1))
    o.b((-0.25, y0 + 0.36, d / 2 + 0.004), (0.36, 0.26, 0.012), CREAM, ENAMEL, 0.004)
    for k in range(3):
        o.tb((-0.37 + k * 0.12, y0 + 0.24, d / 2 + 0.012), (-0.37 + k * 0.12, y0 + 0.48, d / 2 + 0.012), 0.004, BROWN, ENAMEL, 3, False)
    # Rampa con i listelli
    z1, zr = d / 2, d / 2 + 1.05
    o.add(([(0.25, y0, z1), (0.55, y0, z1), (0.55, 0.03, zr), (0.25, 0.03, zr), (0.25, y0 - 0.03, z1), (0.55, y0 - 0.03, z1), (0.55, 0, zr), (0.25, 0, zr)],
           [(0, 1, 2, 3), (7, 6, 5, 4), (0, 3, 7, 4), (1, 5, 6, 2), (2, 6, 7, 3)]), HONEY, WOOD, 20)
    for k in range(1, 7):
        t = k / 7
        o.b((0.4, y0 + (0.03 - y0) * t + 0.012, z1 + (zr - z1) * t), (0.3, 0.016, 0.022), WALNUT, WOOD, 0.004)
    o.hull([(0.25, y0, z1), (0.55, y0, z1), (0.55, 0.03, zr), (0.25, 0.03, zr), (0.25, y0 - 0.06, z1), (0.55, y0 - 0.06, z1), (0.55, 0, zr), (0.25, 0, zr)])
    for sz in (-1, 1):
        o.add(([(-w / 2, y0 + h - 0.01, sz * d / 2), (w / 2, y0 + h - 0.01, sz * d / 2), (0, y0 + h + 0.3, sz * d / 2)], [(0, 1, 2)]), lin('c99a6a'), WOOD, out=(0, 0, sz))
    gable(o, w, d, y0 + h - 0.02, 0.32, 0.12, TERRA, TILE)
    return o


@thing
def scala():
    """Scala a pioli larga, già appoggiata: sale verso −z con pioli piatti da gradino."""
    o = T('scala')
    L, a, w = 3.4, math.radians(58), 0.62
    dy, dz = math.sin(a), -math.cos(a)
    for sx in (-1, 1):
        o.add(K.sweep([(sx * w / 2, 0, 0), (sx * w / 2, L * dy, L * dz)], K.rect(0.022, 0.04)), HONEY, WOOD, 20)
        o.hull([(sx * w / 2 + s * 0.04, t * L * dy + k * 0.022 * abs(dz), t * L * dz + k * 0.022 * dy) for s in (-1, 1) for t in (0, 1) for k in (-1, 1)])
    n = 12
    for i in range(n):
        t = (i + 0.7) / n
        c = (0, t * L * dy, t * L * dz)
        o.b(c, (w - 0.03, 0.028, 0.11), lin('c79a66') if i % 2 else HONEY, WOOD, 0.01, True)
    return o


@thing
def chiusa():
    o = T('chiusa')
    for sx in (-1, 1):
        o.b((sx * 0.62, 0.6, 0), (0.16, 1.9, 0.18), HONEY, WOOD, 0.02, True)
        o.b((sx * 0.62, -0.3, 0), (0.3, 0.3, 0.5), STONE, PLASTER, 0.03, True)
    o.b((0, 1.5, 0), (1.5, 0.14, 0.22), WALNUT, WOOD, 0.02, True)
    o.b((0, -0.4, 0), (1.1, 0.12, 0.3), STONE, PLASTER, 0.02, True)
    g = o.kid('paratoia', (0, 0, 0))
    for i in range(4):
        g.b((0, -0.2 + i * 0.2, 0), (1.07, 0.19, 0.05), lin('b3855a') if i % 2 else HONEY, WOOD, 0.012)
    for sx in (-0.35, 0.35):
        g.b((sx, 0.1, 0.03), (0.06, 0.78, 0.015), IRON, ENAMEL + GLOSS, 0.004)
    g.tb((0, 0.45, 0), (0, 1.9, 0), 0.02, IRON, ENAMEL + GLOSS, 6)
    g.slab(-0.535, 0.535, -0.295, 0.495, -0.025, 0.025)
    g.slab(-0.02, 0.02, 0.45, 1.9, -0.02, 0.02)
    v = o.kid('volantino', (0, 1.62, 0))
    v.add(K.sweep([(0.2 * math.cos(2 * PI * i / 14), 1.62, 0.2 * math.sin(2 * PI * i / 14)) for i in range(14)], K.ngon(0.018, 5), closed=True), CORAL, ENAMEL + GLOSS, 70)
    for i in range(4):
        a = PI * i / 2
        v.tb((0, 1.62, 0), (0.19 * math.cos(a), 1.62, 0.19 * math.sin(a)), 0.012, CORAL, ENAMEL + GLOSS, 4, False)
    v.rev([(0.045, 1.585), (0.045, 1.655), (0, 1.67)], IRON, ENAMEL + GLOSS, 8)
    v.hull([(0.218 * math.cos(2 * PI * i / 14), y, 0.218 * math.sin(2 * PI * i / 14)) for i in range(14) for y in (1.602, 1.638)])
    return o


@thing
def pilone():
    o = T('pilone')
    o.b((0, 0.09, 0), (0.95, 0.18, 0.75), STONE, PLASTER, 0.03, True)
    o.b((0, 1.13, 0), (0.75, 1.9, 0.55), WHITE, PLASTER, 0.035, True, 2)
    o.b((0, 2.1, 0), (0.85, 0.08, 0.65), lin('e8dcc4'), PLASTER, 0.02)
    # Nicchia ad arco, azzurra dentro
    zf = 0.276
    arc = [(0.2 * math.cos(PI * i / 10), 1.5 + 0.2 * math.sin(PI * i / 10), zf) for i in range(11)]
    o.add(([(0.2, 1.05, zf)] + arc + [(-0.2, 1.05, zf)], [tuple(range(13))]), lin('8fb0cf'), PLASTER, out=(0, 0, 1))
    o.path([(0.215, 1.05, zf + 0.005)] + [(x * 1.07, 1.5 + (y - 1.5) * 1.07, z + 0.005) for x, y, z in arc] + [(-0.215, 1.05, zf + 0.005)], 0.018, lin('e8dcc4'), PLASTER, 5)
    o.b((0, 1.03, zf + 0.04), (0.5, 0.04, 0.12), STONE, PLASTER, 0.01)
    # Lumino e vasetto
    o.rev([(0.03, 1.05), (0.034, 1.12), (0.026, 1.13)], lin('c8453a'), GLASS + NIGHT, 8, (0.08, 0, zf + 0.05))
    o.cone((0.08, 1.125, zf + 0.05), (0.08, 1.16, zf + 0.05), 0.01, FLAME, ENAMEL + NIGHT, 5)
    o.rev([(0.025, 1.05), (0.035, 1.1), (0, 1.1)], TERRA, PLASTER, 8, (-0.09, 0, zf + 0.05))
    for k, c in enumerate((PINK, WHITE, PINK)):
        o.ball((-0.09 + (k - 1) * 0.025, 1.14 + 0.01 * (k % 2), zf + 0.05), 0.02, c, LEAF, 5, m=3)
    gable(o, 0.75, 0.55, 2.14, 0.3, 0.14, TERRA, TILE, 0.06)
    for sz in (-1, 1):
        o.add(([(-0.37, 2.14, sz * 0.27), (0.37, 2.14, sz * 0.27), (0, 2.38, sz * 0.27)], [(0, 1, 2)]), WHITE, PLASTER, out=(0, 0, sz))
    return o


@thing
def staccionata():
    o = T('staccionata')
    for x in (-1.5, 0, 1.5):
        o.rev([(0.06, -0.2), (0.058, 1.05), (0.03, 1.1), (0, 1.11)], HONEY if x else lin('ad8050'), WOOD, 7, (x, 0, 0), solid=True)
    for y in (0.45, 0.85):
        o.path([(-1.6, y, 0.05), (-0.7, y + 0.015, 0.055), (0.6, y - 0.01, 0.05), (1.6, y + 0.005, 0.055)], 0.045, lin('c1915f'), WOOD, 6)
        o.slab(-1.6, 1.6, y - 0.045, y + 0.045, 0.005, 0.1)
    return o


@thing
def mulino():
    o = T('mulino')
    H, a, b = 6.0, 0.9, 0.22
    leg = lambda sx, sz, y: (sx * (a + (b - a) * y / H), y, sz * (a + (b - a) * y / H))
    for sx in (-1, 1):
        for sz in (-1, 1):
            o.tb(leg(sx, sz, 0), leg(sx, sz, H), 0.03, SAGE, ENAMEL + GLOSS, 4)
    ys = [0.2, 1.4, 2.5, 3.5, 4.4, 5.2, 5.9]
    for y0, y1 in zip(ys, ys[1:]):
        for (s0, s1) in (((1, 1), (-1, 1)), ((-1, 1), (-1, -1)), ((-1, -1), (1, -1)), ((1, -1), (1, 1))):
            o.tb(leg(*s0, y0), leg(*s1, y0), 0.014, SAGE, ENAMEL + GLOSS, 3, False)
            o.tb(leg(*s0, y0), leg(*s1, y1), 0.011, SAGE, ENAMEL + GLOSS, 3, False)
    o.b((0, H + 0.02, 0), (0.6, 0.05, 0.6), HONEY, WOOD, 0.01)
    o.b((0, H + 0.2, 0.05), (0.22, 0.3, 0.5), SAGE, ENAMEL + GLOSS, 0.04)
    # Timone
    o.tb((0, H + 0.2, -0.2), (0, H + 0.2, -1.5), 0.016, SAGE, ENAMEL + GLOSS, 4)
    o.sheet([[(0, H + 0.5, -1.1), (0, H + 0.55, -1.9)], [(0, H - 0.1, -1.1), (0, H - 0.15, -1.9)]], CORAL, ENAMEL + GLOSS)
    o.slab(-0.12, 0.12, 0, H, -0.12, 0.12)
    g = o.kid('girante', (0, H + 0.2, 0.4))
    c, n = Vector((0, H + 0.2, 0.4)), 16
    g.tb((0, H + 0.2, 0.3), (0, H + 0.2, 0.46), 0.07, CORAL, ENAMEL + GLOSS, 8)
    for r in (0.45, 1.05):
        g.add(K.sweep([(r * math.cos(2 * PI * i / 20), H + 0.2 + r * math.sin(2 * PI * i / 20), 0.4) for i in range(20)], K.ngon(0.012, 3), closed=True), SAGE, ENAMEL + GLOSS, 70)
    for i in range(n):
        t = 2 * PI * i / n
        u, w = Vector((math.cos(t), math.sin(t), 0)), Vector((-math.sin(t), math.cos(t), 0))
        p = lambda r, s, dz: tuple(c + u * r + w * s + Vector((0, 0, dz)))
        g.sheet([[p(0.42, -0.05, 0.03), p(1.08, -0.14, 0.05)], [p(0.42, 0.05, -0.03), p(1.08, 0.14, -0.05)]], CREAM if i % 2 else lin('dfe6d6'), ENAMEL + GLOSS)
    for i in range(4):
        t = PI * i / 2 + 0.2
        g.tb(tuple(c), tuple(c + Vector((math.cos(t), math.sin(t), 0)) * 1.05), 0.01, SAGE, ENAMEL + GLOSS, 3, False)
    return o


@thing
def barchetta():
    """Barchetta capovolta: chiglia in su, poggia sui bordi."""
    o = T('barchetta')
    L, n, m = 2.4, 9, 7
    rings, zs = [], [-L / 2 + L * i / (n - 1) for i in range(n)]
    for i, z in enumerate(zs):
        t = i / (n - 1)
        hw = 0.56 * math.sin(PI * (0.06 + 0.9 * t)) ** 0.6 * (1 if t < 0.5 else 0.93 + 0.14 * (1 - t))
        hh = 0.42 + 0.06 * abs(2 * t - 1) ** 2
        rings.append([(hw * math.cos(PI * j / (m - 1)), 0.02 + hh * math.sin(PI * j / (m - 1)) ** 0.8, z) for j in range(m)])
    geo = K.loft(rings, True, True, closed=False)
    o.add(geo, [SKY if (k % (m - 1)) not in (0, m - 2) else CREAM for k in range((n - 1) * (m - 1))] + [SKY, SKY], ENAMEL + GLOSS, 50, out=lambda p: (p[0], 1, p[2] * 0.3))
    o.path([(0, 0.02 + 0.48, -L / 2 + 0.02)] + [(0, r[m // 2][1] + 0.015, r[0][2]) for r in rings[1:-1]] + [(0, 0.5, L / 2 - 0.02)], 0.022, HONEY, WOOD, 4)
    for sx in (-1, 1):
        o.path([(sx * r[0][0] * 1.01, 0.03, r[0][2]) for r in rings], 0.02, HONEY, WOOD, 4)
    for a, b in zip(rings, rings[1:]):
        o.hull([p for r in (a, b) for p in r])
    return o


# ───────────────────────── grandi ─────────────────────────

MAST, WALK, RISE = 0.6, 0.45, 0.2  # mezzo lato del traliccio, larghezza della scala, alzata


def lattice(o, p, q, r, s, bays, col, t=0.012):
    """Controventi fra due correnti p→q e r→s."""
    P, Q, R, S = Vector(p), Vector(q), Vector(r), Vector(s)
    for i in range(bays):
        a, b = P + (Q - P) * i / bays, R + (S - R) * (i + 1) / bays
        if i % 2:
            a, b = R + (S - R) * i / bays, P + (Q - P) * (i + 1) / bays
        o.tb(tuple(a), tuple(b), t, col, ENAMEL + GLOSS, 3, False)


@thing
def gru():
    """Gru da cantiere come una giostra gentile: una scala a chiocciola larga gira attorno al traliccio fino al braccio,
    la coda è una gradinata che sale al tetto della cabina."""
    o = T('gru')
    a, W, top = MAST, WALK, 11.2
    for sx in (-1, 1):
        for sz in (-1, 1):
            o.b((sx * (a - 0.05), top / 2, sz * (a - 0.05)), (0.1, top, 0.1), YELLOW, ENAMEL + GLOSS, 0)
            o.b((sx * (a - 0.02), 0.11, sz * (a - 0.02)), (0.3, 0.22, 0.3), CORAL, ENAMEL + GLOSS, 0.03)
    c = [(a, a), (-a, a), (-a, -a), (a, -a)]
    for k in range(4):
        (x0, z0), (x1, z1) = c[k], c[(k + 1) % 4]
        lattice(o, (x0, 0.2, z0), (x0, top, z0), (x1, 0.2, z1), (x1, top, z1), 11, YELLOW)
        for y in range(1, 12):
            o.tb((x0, y - 0.05, z0), (x1, y - 0.05, z1), 0.012, YELLOW, ENAMEL + GLOSS, 3, False)
    o.slab(-a, a, 0, top, -a, a)
    # Scala: quattro gradini e un pianerottolo per lato, un metro a lato, dodici lati
    m = a + W / 2
    C = [Vector((m, 0, m)), Vector((-m, 0, m)), Vector((-m, 0, -m)), Vector((m, 0, -m))]
    for i in range(12):
        A, B = C[i % 4], C[(i + 1) % 4]
        d = (B - A).normalized()
        along_x = abs(d.x) > 0.5
        out = (A + B).normalized()
        for k in range(1, 5):
            p = A + d * (W / 2 + 0.3 * (k - 0.5))
            o.b((p.x, i + RISE * k - 0.12, p.z), (0.3, 0.24, W) if along_x else (W, 0.24, 0.3), HONEY if k % 2 else lin('c79a66'), WOOD, 0, True)
        o.b((B.x, i + 0.88, B.z), (W, 0.24, W), CREAM, ENAMEL + GLOSS, 0, True)
        for s in (-1, 1):
            e = out * (s * (W / 2 - 0.02))
            o.add(K.sweep([(A.x + e.x, i - 0.07 if i else 0.0, A.z + e.z), (B.x + e.x, i + 0.93, B.z + e.z)], K.rect(0.015, 0.035)), YELLOW, ENAMEL + GLOSS, 20)
        # Corrimano dal lato di fuori
        g = out * (W / 2 - 0.02)
        post = lambda P, y: o.tb((P.x + g.x + d.x * 0.2, y, P.z + g.z + d.z * 0.2), (P.x + g.x + d.x * 0.2, y + 0.42, P.z + g.z + d.z * 0.2), 0.012, CORAL, ENAMEL + GLOSS, 4)
        post(A, i)
        post(B - d * 0.4, i + 1)
        o.tb((A.x + g.x + d.x * 0.2, i + 0.42, A.z + g.z + d.z * 0.2), (B.x + g.x - d.x * 0.2, i + 1.42, B.z + g.z - d.z * 0.2), 0.012, CORAL, ENAMEL + GLOSS, 4)
    # Ralla e braccio: sopra ci si cammina
    o.rev([(0.78, 10.98), (0.82, 11.03), (0.82, 11.2), (0.7, 11.24)], CREAM, ENAMEL + GLOSS, 14)
    z0, z1, yb, yt = -3.9, 9.6, 11.24, 12.0
    o.b((0, yt - 0.02, (z0 + z1) / 2), (2 * a, 0.04, z1 - z0), YELLOW, ENAMEL + GLOSS, 0)
    for sx in (-1, 1):
        x = sx * (a - 0.03)
        o.b((x, yb + 0.03, (z0 + z1) / 2), (0.06, 0.06, z1 - z0), YELLOW, ENAMEL + GLOSS, 0)
        lattice(o, (x, yb + 0.03, z0), (x, yb + 0.03, z1), (x, yt - 0.04, z0), (x, yt - 0.04, z1), 18, YELLOW, 0.016)
    lattice(o, (-a + 0.03, yb + 0.03, z0), (-a + 0.03, yb + 0.03, z1), (a - 0.03, yb + 0.03, z0), (a - 0.03, yb + 0.03, z1), 12, YELLOW)
    for z in (z0, z1):
        o.b((0, (yb + yt) / 2, z), (2 * a, yt - yb, 0.06), YELLOW, ENAMEL + GLOSS, 0)
    o.slab(-a, a, yb, yt, z0, z1)
    # Coda: contrappesi a gradinata, larga 70 cm, con il passaggio di fianco
    n, tread, rise, zs = 8, 0.35, 0.24, -3.4
    for j in range(1, n + 1):
        zc = zs + tread * (j - 0.5)
        o.b((-0.25, yt + rise * j / 2, zc), (0.7, rise * j, tread), CREAM if j % 2 else lin('e6d3ae'), ENAMEL + GLOSS, 0, True)
        o.b((-0.25, yt + rise * j - 0.015, zc), (0.72, 0.03, tread + 0.02), CORAL, ENAMEL + GLOSS, 0)
    # Cabina: il tetto è la cima
    ch = rise * n
    o.b((-0.25, yt + ch / 2, 0), (0.7, ch, 1.2), CREAM, ENAMEL + GLOSS, 0.03, True)
    o.b((-0.25, yt + ch - 0.02, 0), (0.8, 0.04, 1.3), CORAL, ENAMEL + GLOSS, 0)
    o.b((-0.25, yt + 1.15, 0.602), (0.5, 0.8, 0.02), GLASSC, GLASS + NIGHT, 0)
    o.b((-0.602, yt + 1.15, 0.1), (0.02, 0.8, 0.8), GLASSC, GLASS + NIGHT, 0)
    o.b((0.102, yt + 1.15, 0.1), (0.02, 0.8, 0.8), GLASSC, GLASS + NIGHT, 0)
    o.tb((-0.5, yt + ch, -0.5), (-0.5, yt + ch + 0.05, -0.5), 0.02, CORAL, ENAMEL + GLOSS, 5)
    o.ball((-0.5, yt + ch + 0.065, -0.5), 0.035, WARM, ENAMEL + NIGHT, 6, m=3)
    # Tiranti con le lucine, lungo i due bordi del braccio
    for sx in (-1, 1):
        p, q = Vector((sx * 0.56 if sx > 0 else -0.56, yt + ch - 0.05, 0.5)), Vector((sx * 0.56, yt, 9.3))
        o.path([tuple(p), tuple(q)], 0.014, CORAL, ENAMEL + GLOSS, 4, True)
        for i in range(1, 9):
            w = p + (q - p) * (i / 12)
            o.ball((w.x, w.y - 0.07, w.z), 0.045, WARM, ENAMEL + NIGHT, 6, (1, 1.2, 1), 3)
    o.b((0, yb - 0.08, 6.5), (0.5, 0.16, 0.6), CORAL, ENAMEL + GLOSS, 0.03)
    # Altalena appesa al carrello
    s = o.kid('altalena', (0, yb - 0.16, 6.5))
    for sx in (-1, 1):
        s.tb((sx * 0.36, yb - 0.16, 6.5), (sx * 0.36, 0.47, 6.5), 0.008, HONEY, WOOD, 3, False)
    s.b((0, 0.45, 6.5), (0.86, 0.04, 0.32), CORAL, WOOD, 0.012, True)
    return o


GLASSC = lin('37424a')


@thing
def statua():
    """Un signore con la bombetta, inventato: figura da pedina, con una valigia, il bastone e il soprabito sul braccio."""
    o = T('statua')
    B, B2 = BRONZE, lin('c0975e')
    o.rev([(1.25, 0), (1.25, 0.18), (1.2, 0.22), (0, 0.22)], STONE, PLASTER, 20, solid=True)
    o.rev([(0.95, 0.22), (0.95, 0.46), (0.9, 0.5), (0, 0.5)], lin('e3d5b8'), PLASTER, 20, solid=True)
    # Cappotto lungo
    S = (1, 1, 0.72)
    low = [(0.3, 0.6), (0.33, 0.66), (0.3, 1.1), (0.25, 1.5)]
    up = [(0.25, 1.5), (0.29, 1.8), (0.33, 1.95), (0.3, 2.01), (0.1, 2.05), (0, 2.05)]
    for prof in (low, up):
        geo = K.revolve([(0, prof[0][1])] + prof if prof is low else prof, 12, (0, 0, 0), 'y')
        geo = [(x, y, z * S[2]) for x, y, z in geo[0]], geo[1]
        o.add(geo, B, ENAMEL + GLOSS, 60, out=lambda p: (p[0], 0, p[2]) if p[1] < 2.0 else (0, 1, 0))
        o.hull([(r * math.cos(2 * PI * j / 12), y, r * math.sin(2 * PI * j / 12) * S[2]) for r, y in prof if r > 0 for j in range(12)])
    for sx in (-1, 1):
        o.ball((sx * 0.12, 0.55, 0.2), 0.1, B2, ENAMEL + GLOSS, 7, (0.8, 0.55, 1.5), 4, solid=True)
        o.ball((sx * 0.03, 1.2 + (sx + 1) * 0.15, 0.2), 0.022, B2, ENAMEL + GLOSS, 5, m=3)
    # Testa, baffi, bombetta
    o.ball((0, 2.2, 0), 0.16, B, ENAMEL + GLOSS, 10, (1, 1.05, 1), 6, solid=True)
    o.cone((0, 2.2, 0.14), (0, 2.18, 0.21), 0.035, B, ENAMEL + GLOSS, 5)
    for sx in (-1, 1):
        o.ball((sx * 0.05, 2.13, 0.15), 0.035, B2, ENAMEL + GLOSS, 6, (1.5, 0.6, 0.6), 3)
    o.rev([(0.19, 2.325), (0.205, 2.33), (0.21, 2.345), (0.165, 2.34), (0.165, 2.42), (0.14, 2.475), (0.08, 2.5), (0, 2.5)], B2, ENAMEL + GLOSS, 14, solid=True)
    o.rev([(0.168, 2.345), (0.168, 2.375)], CORAL, ENAMEL + GLOSS, 14)
    # Braccio destro sul bastone
    o.path([(-0.31, 1.93, 0), (-0.47, 1.62, 0.1), (-0.5, 1.47, 0.3)], 0.07, B, ENAMEL + GLOSS, 6, True)
    o.tb((-0.5, 0.5, 0.3), (-0.5, 1.42, 0.3), 0.022, B2, ENAMEL + GLOSS, 6)
    o.ball((-0.5, 1.44, 0.3), 0.105, B2, ENAMEL + GLOSS, 8, (1, 0.55, 1), 4, solid=True)
    o.slab(-0.53, -0.47, 0.5, 1.4, 0.27, 0.33)
    # Braccio sinistro piegato, col soprabito sopra
    o.path([(0.31, 1.93, 0), (0.45, 1.6, 0.0), (0.2, 1.6, 0.3)], 0.07, B, ENAMEL + GLOSS, 6, True)
    o.b((0.34, 1.685, 0.17), (0.36, 0.07, 0.4), CORAL, ENAMEL, 0.03, True, 2)
    o.b((0.34, 1.45, 0.355), (0.34, 0.5, 0.05), CORAL, ENAMEL, 0.022, True)
    for sx in (-1, 1):
        o.ball((sx * 0.31, 1.93, 0), 0.1, B, ENAMEL + GLOSS, 7, (1, 0.75, 1), 4, solid=True)
    # Valigia
    o.b((0.68, 0.78, -0.05), (0.26, 0.56, 0.6), lin('b9744d'), ENAMEL, 0.035, True, 2)
    for z in (-0.22, 0.12):
        o.b((0.68, 0.78, z), (0.275, 0.57, 0.035), HONEY, ENAMEL, 0.004)
    o.path([(0.82, 0.86, -0.13), (0.86, 0.86, -0.1), (0.86, 0.86, 0.0), (0.82, 0.86, 0.03)], 0.012, HONEY, ENAMEL, 4)
    return o


SECTION = [(-1.3, 0.95), (-1.42, 1.15), (-1.42, 1.95), (-1.42, 3.2), (-1.3, 3.55), (-0.9, 3.78), (0, 3.85), (0.9, 3.78), (1.3, 3.55), (1.42, 3.2), (1.42, 1.95), (1.42, 1.15), (1.3, 0.95)]


def coach(o, z0, z1, nose):
    """Cassa del treno: sezione costante, testata arrotondata; col muso se è la motrice."""
    roof, tones = lin('7f9478'), [SAGE, SAGE, CREAM, CREAM, 0, 0, 0, 0, CREAM, CREAM, SAGE, SAGE, BROWN]
    ring = lambda z, k=1.0, q=1.0: [(x * k, 2.0 + (y - 2.0) * (q if y > 2 else 1), z) for x, y in SECTION]
    st = [ring(z0 + 0.02, 0.9, 0.93), ring(z0 + 0.25), ring(z1 - (1.9 if nose else 0.25))]
    st += [ring(z1 - 0.9, 0.96, 0.97), ring(z1 - 0.25, 0.86, 0.9), ring(z1, 0.7, 0.8)] if nose else [ring(z1 - 0.02, 0.9, 0.93)]
    geo = K.loft(st)
    n = len(SECTION)
    cols = [tones[i % n] or roof for i in range((len(st) - 1) * n)] + [CREAM, SAGE if nose else CREAM]
    o.add(geo, cols, [ENAMEL + GLOSS] * len(cols), 50)
    for a, b in zip(st, st[1:]):
        o.hull(a + b)
    # Finestrini che si accendono, porte, fascia
    L = z1 - z0 - (2.2 if nose else 0.6)
    k = int(L // 1.55)
    for sx in (-1, 1):
        for i in range(k):
            z = z0 + 0.3 + (i + 0.5) * L / k
            door = i in (1, k - 2)
            o.b((sx * 1.425, 2.0 if door else 2.55, z), (0.03, 1.9 if door else 0.85, 0.95 if door else 1.2), CORAL if door else GLASSC, ENAMEL + GLOSS if door else GLASS + NIGHT, 0.012)
            if door:
                o.b((sx * 1.435, 2.5, z), (0.03, 0.7, 0.6), GLASSC, GLASS + NIGHT, 0.01)
        o.b((sx * 1.425, 1.97, (z0 + z1) / 2 - (0.9 if nose else 0)), (0.02, 0.07, z1 - z0 - (2.6 if nose else 0.8)), CORAL, ENAMEL + GLOSS, 0)
    for z in ((z0 + z1) / 2 - 2.5, (z0 + z1) / 2 + 2.0):
        o.b((0, 3.9, z), (1.5, 0.2, 2.2), CREAM, ENAMEL + GLOSS, 0.06, True, 2)
    if nose:
        o.b((0, 2.72, z1 - 0.09), (1.75, 0.8, 0.5), GLASSC, GLASS + NIGHT, 0.1, False, 2)
        for sx in (-1, 1):
            o.ball((sx * 0.72, 1.55, z1 - 0.04), 0.11, WARM, ENAMEL + NIGHT, 8, (1, 1, 0.5), 4)
        o.b((0, 1.2, z1 - 0.02), (1.7, 0.3, 0.2), CORAL, ENAMEL + GLOSS, 0.06, True, 2)


@thing
def treno():
    o = T('treno')
    cars = [(-13.65, -0.65, False), (0.15, 13.65, True)]
    i = 0
    for z0, z1, nose in cars:
        coach(o, z0, z1, nose)
        for zb in (z0 + 2.6, z1 - (3.2 if nose else 2.6)):
            o.b((0, 0.62, zb), (2.1, 0.4, 2.9), BROWN, ENAMEL, 0.08, True, 2)
            for dz in (-0.9, 0.9):
                i += 1
                w = o.kid(f'ruota{i}', (0, 0.46, zb + dz))
                c = (0, 0.46, zb + dz)
                for sx in (-1, 1):
                    w.add(K.revolve([(0, sx * 0.66), (0.4, sx * 0.66), (0.46, sx * 0.68), (0.5, sx * 0.76), (0.46, sx * 0.79), (0, sx * 0.79)], 14, c, 'x'), lin('6b5547'), ENAMEL + GLOSS, 40)
                    w.b((sx * 0.8, 0.46, zb + dz), (0.02, 0.5, 0.09), CORAL, ENAMEL + GLOSS, 0)
                    w.hull([(sx * xx, 0.46 + 0.48 * math.sin(2 * PI * j / 10), zb + dz + 0.48 * math.cos(2 * PI * j / 10)) for xx in (0.66, 0.79) for j in range(10)])
                w.tb((-0.66, 0.46, zb + dz), (0.66, 0.46, zb + dz), 0.07, BROWN, ENAMEL, 6, False)
        o.b((0, 0.98, (z0 + z1) / 2), (2.2, 0.5, 4.0), BROWN, ENAMEL, 0.08, True, 2)
    o.b((0, 2.3, -0.25), (2.3, 2.5, 0.84), lin('6b5547'), ENAMEL, 0.15, True, 2)
    return o


@thing
def mongolfiera():
    o = T('mongolfiera')
    prof = [(0.7, 3.0), (1.6, 3.9), (2.9, 5.4), (3.9, 7.2), (4.3, 9.0), (4.1, 10.6), (3.3, 12.0), (2.0, 12.9), (0.8, 13.4), (0.12, 13.5)]
    n, gore = 24, [APRICOT, CREAM, SKY]
    puff = lambda j: 1 + 0.026 * abs(math.sin(PI * j / 2))  # ogni spicchio, largo due passi, si gonfia al centro
    point = lambda r, y, j: (r * puff(j) * math.cos(2 * PI * j / n), y, r * puff(j) * math.sin(2 * PI * j / n))
    ends = [prof[0]] + prof + [prof[-1]]
    curve = lambda a, b, c, d, t: tuple(0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3) for p, q, r, s in zip(a, b, c, d))
    soft = [curve(*ends[i:i + 4], t / 2) for i in range(len(prof) - 1) for t in range(2)] + [prof[-1]]
    around = [j / 2 for j in range(n * 2)]
    rings = [[point(r, y, j) for j in around] for r, y in soft]
    geo = K.loft(rings, False, True)
    o.add(geo, [gore[int(around[i % len(around)] // 2) % 3] for i in range(len(geo[1]) - 1)] + [CORAL], PLASTER, 60, out=lambda p: (p[0], p[1] - 8.5, p[2]))
    o.hull([p for r in rings for p in r])
    # Bocca: gonna corallo e l'interno chiaro
    o.rev([(0.72, 3.0), (0.62, 2.72)], CORAL, PLASTER, n)
    o.add(([(0.7 * math.cos(-2 * PI * j / 12), 3.02, 0.7 * math.sin(-2 * PI * j / 12)) for j in range(12)], [tuple(range(12))]), lin('f6dcb6'), PLASTER, out=(0, -1, 0))
    # Cesta di vimini, aperta sopra
    w, h, t = 1.3, 1.0, 0.05
    o.b((0, t / 2, 0), (w, t, w), WICKER, WOOD, 0.01, True)
    for sx in (-1, 1):
        o.b((sx * (w - t) / 2, h / 2, 0), (t, h, w), WICKER, WOOD, 0.02, True)
        o.b((0, h / 2, sx * (w - t) / 2), (w, h, t), lin('ad8249'), WOOD, 0.02, True)
    for sx in (-1, 1):
        o.slab(sx * w / 2 - 0.04, sx * w / 2 + 0.04, h - 0.04, h + 0.04, -w / 2 - 0.04, w / 2 + 0.04)
        o.slab(-w / 2 - 0.04, w / 2 + 0.04, h - 0.04, h + 0.04, sx * w / 2 - 0.04, sx * w / 2 + 0.04)
    for y in (0.25, 0.5, 0.75):
        o.add(K.sweep([(sx * (w / 2 + 0.004), y, sz * (w / 2 + 0.004)) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))], K.ngon(0.012, 3), closed=True), lin('a37a42'), WOOD, 70)
    o.add(K.sweep([(sx * w / 2, h, sz * w / 2) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))], K.ngon(0.04, 6), closed=True), CORAL, ENAMEL, 70)
    for sx in (-1, 1):
        for sz in (-1, 1):
            o.path([(sx * 0.6, h, sz * 0.6), (sx * 0.32, 2.25, sz * 0.32)], 0.02, HONEY, WOOD, 5, True)
            for q in (0.35, 0.92):
                a = math.atan2(sz, sx) + (q - 0.6)
                o.tb((sx * 0.32, 2.25, sz * 0.32), (0.66 * math.cos(a), 2.78, 0.66 * math.sin(a)), 0.007, BROWN, ENAMEL, 3, False)
        o.ball((sx * (w / 2 + 0.07), 0.62, 0.3 * sx), 0.1, CORAL, PLASTER, 7, (0.7, 1.2, 1), 4)
    o.add(K.sweep([(sx * 0.32, 2.25, sz * 0.32) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))], K.ngon(0.02, 4), closed=True), CREAM, ENAMEL + GLOSS, 70)
    for sx in (-1, 1):
        o.rev([(0.07, 2.2), (0.09, 2.25), (0.09, 2.42), (0.05, 2.46)], GOLD, ENAMEL + GLOSS, 8, (sx * 0.12, 0, 0))
        o.tb((sx * 0.12, 2.25, 0), (sx * 0.32, 2.25, sx * 0.32), 0.012, CREAM, ENAMEL + GLOSS, 3, False)
    f = o.kid('fiamma', (0, 2.46, 0))
    f.rev([(0.02, 2.46), (0.17, 2.62), (0.2, 2.8), (0.12, 3.1), (0, 3.45)], FLAME, ENAMEL + ALWAYS, 8, angle=80)
    f.rev([(0.02, 2.5), (0.09, 2.62), (0.1, 2.8), (0, 3.1)], lin('fff0c0'), ENAMEL + ALWAYS, 6, angle=80)
    return o


# ───────────────────────── interno del negozio ─────────────────────────

GOODS = [CORAL, APRICOT, SKY, SAGE, LEMON, lin('c98fb0'), CREAM, lin('7fae9c'), TERRA, lin('e2c05a')]


@thing
def scaffale():
    o = T('scaffale')
    L, D, H = 3.0, 0.9, 1.8
    o.b((0, 0.08, 0), (L, 0.16, D), CORAL, ENAMEL + GLOSS, 0.02, True)
    o.b((0, H / 2 + 0.06, 0), (L - 0.04, H - 0.12, 0.04), CREAM, ENAMEL, 0.01, True)
    o.b((0, H - 0.02, 0), (L, 0.04, 0.5), CREAM, ENAMEL + GLOSS, 0.012, True)
    for sx in (-1, 1):
        o.b((sx * (L / 2 - 0.02), H / 2, 0), (0.04, H, D), CREAM, ENAMEL + GLOSS, 0.012, True)
    levels = [(0.16, 0.26), (0.56, 0.22), (0.94, 0.2), (1.3, 0.24)]
    seed = 0
    for sz in (-1, 1):
        for li, (y, h) in enumerate(levels):
            d = 0.4 if li else 0.43
            if li:
                o.b((0, y - 0.015, sz * (0.02 + d / 2)), (L - 0.08, 0.03, d), CREAM, ENAMEL + GLOSS, 0.008)
                o.b((0, y - 0.03, sz * (0.02 + d - 0.006)), (L - 0.08, 0.035, 0.012), CORAL, ENAMEL, 0)
            o.slab(-L / 2 + 0.04, L / 2 - 0.04, y - 0.03, y + h, sz * 0.02, sz * (0.02 + d))
            x = -L / 2 + 0.07
            while x < L / 2 - 0.2:
                seed += 1
                jar = (seed * 7 + li) % 3 == 0
                wd = 0.12 if jar else 0.16 + 0.06 * ((seed * 5) % 4)
                col, run = GOODS[(seed * 3 + li * 2) % len(GOODS)], 1 + (seed % 3)
                for _ in range(run):
                    if x + wd > L / 2 - 0.06:
                        break
                    for row in range(1):
                        zc = sz * (0.02 + d - 0.09 - row * 0.17)
                        if jar:
                            o.rev([(0.048, y), (0.05, y + h - 0.045), (0.04, y + h - 0.04), (0.04, y + h), (0, y + h)], lambda i, j, c=col: WHITE if i >= 2 else c, ENAMEL + GLOSS, 5, (x + wd / 2, 0, zc), angle=70)
                        else:
                            o.add(K.box((x + wd / 2, y + h / 2, zc - sz * 0.08), (wd - 0.012, h, 0.31), 'xXYzZ'), col, PLASTER)
                            o.add(K.box((x + wd / 2, y + h * 0.55, zc + sz * 0.076), (wd - 0.05, h * 0.3, 0.002), 'Z' if sz > 0 else 'z'), CREAM, PLASTER, out=(0, 0, sz))
                    x += wd
                x += 0.015
    return o


@thing
def frigo():
    """Frigo a pozzetto aperto: dentro è illuminato."""
    o = T('frigo')
    L, D, H, t = 2.0, 0.95, 0.85, 0.07
    o.b((0, 0.06, 0), (L - 0.06, 0.12, D - 0.06), CORAL, ENAMEL, 0.02, True)
    o.b((0, 0.3, 0), (L, 0.4, D), CREAM, ENAMEL + GLOSS, 0.05, True, 2)
    for sx in (-1, 1):
        o.b((sx * (L - t) / 2, 0.65, 0), (t, 0.4, D), CREAM, ENAMEL + GLOSS, 0.03, True, 2)
        o.b((0, 0.65, sx * (D - t) / 2), (L, 0.4, t), CREAM, ENAMEL + GLOSS, 0.03, True, 2)
    o.add(K.sweep([(sx * (L / 2 - 0.035), H, sz * (D / 2 - 0.035)) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))], K.ngon(0.03, 6), closed=True), SKY, ENAMEL + GLOSS, 70)
    # Luce lungo il bordo interno e fondo chiaro
    for sz in (-1, 1):
        o.b((0, 0.8, sz * (D / 2 - t - 0.01)), (L - 2 * t - 0.04, 0.03, 0.02), lin('fff3d6'), ENAMEL + ALWAYS, 0)
    o.add(K.box((0, 0.5, 0), (L - 2 * t, 0.01, D - 2 * t), 'Y'), lin('dcebf0'), ENAMEL + ALWAYS * 0, out=(0, 1, 0))
    seed = 0
    for i in range(9):
        for j in range(3):
            seed += 1
            hgt = 0.13 + 0.01 * (seed % 3)
            o.add(K.box((-0.8 + i * 0.2, 0.5 + hgt / 2, -0.26 + j * 0.26), (0.17, hgt, 0.22), 'xXYzZ'), GOODS[(seed * 3 + j) % len(GOODS)], PLASTER)
    o.slab(-L / 2 + t, L / 2 - t, 0.4, 0.64, -D / 2 + t, D / 2 - t)
    return o


@thing
def cassa():
    o = T('cassa')
    o.b((0, 0.42, 0), (2.4, 0.84, 0.62), CREAM, ENAMEL + GLOSS, 0.04, True, 2)
    o.b((0, 0.1, 0.005), (2.42, 0.2, 0.64), SAGE, ENAMEL, 0.02)
    o.b((-0.35, 0.845, 0), (1.5, 0.02, 0.44), DARKIN, 3, 0.006, True)
    for x in (-1.1, 0.4):
        o.tb((x, 0.84, -0.22), (x, 0.84, 0.22), 0.022, CORAL, ENAMEL + GLOSS, 6)
    o.b((-0.5, 0.875, 0), (0.03, 0.05, 0.4), CORAL, ENAMEL + GLOSS, 0.01)
    o.b((0.85, 0.86, 0), (0.62, 0.04, 0.5), SAGE, ENAMEL + GLOSS, 0.015, True)
    # Registratore con lo schermo acceso
    o.b((0.55, 0.95, -0.42), (0.42, 0.22, 0.3), lin('e7d8b8'), ENAMEL + GLOSS, 0.03, True, 2)
    o.b((0.55, 0.47, -0.42), (0.5, 0.94, 0.26), CREAM, ENAMEL + GLOSS, 0.03, True, 2)
    o.b((0.55, 1.2, -0.46), (0.34, 0.26, 0.03), CREAM, ENAMEL + GLOSS, 0.012, True)
    o.b((0.55, 1.2, -0.443), (0.3, 0.21, 0.004), lin('bfe0d8'), ENAMEL + ALWAYS, 0)
    for i in range(3):
        for j in range(4):
            o.b((0.44 + j * 0.07, 1.065, -0.37 + i * 0.055), (0.05, 0.012, 0.04), [CORAL, SAGE, APRICOT][i], ENAMEL, 0)
    return o


@thing
def cesto():
    o = T('cesto')
    n = 14
    prof = [(0.2, 0), (0.24, 0.02), (0.31, 0.2), (0.33, 0.24), (0.3, 0.24), (0.27, 0.2), (0.2, 0.06), (0, 0.06)]
    o.rev(prof, lambda i, j: WICKER if (i + j) % 2 else lin('a67c44'), WOOD, n, solid=True)
    o.rev([(0.335, 0.225), (0.345, 0.245), (0.325, 0.262), (0.3, 0.245)], lin('a67c44'), WOOD, n)
    tones = [lin('e8963a'), RED, LEMON, lin('a9b84f'), lin('e8963a'), lin('c4573d'), lin('d9a84a')]
    k = 0
    for ring, cnt, y in ((0.2, 9, 0.2), (0.1, 5, 0.25), (0, 1, 0.29)):
        for i in range(cnt):
            a = 2 * PI * i / cnt + ring * 3
            k += 1
            r = 0.058 + 0.008 * (k % 3)
            o.ball((ring * math.cos(a), y + 0.01 * (k % 2), ring * math.sin(a)), r, tones[k % len(tones)], ENAMEL + GLOSS, 6, (1, 0.92, 1), 3)
    o.slab(-0.2, 0.2, 0.06, 0.26, -0.2, 0.2)
    return o


@thing
def porta():
    """Porta scorrevole: due ante di vetro che rientrano dietro i fianchi fissi."""
    o = T('porta')
    for sx in (-1, 1):
        o.b((sx * 2.0, 1.25, 0), (0.1, 2.5, 0.16), CREAM, ENAMEL + GLOSS, 0.02, True)
        o.b((sx * 1.02, 1.15, 0), (0.06, 2.3, 0.12), CREAM, ENAMEL + GLOSS, 0.015, True)
        o.b((sx * 1.5, 1.2, -0.045), (0.9, 2.1, 0.012), GLASSC, GLASS, 0, True)
        o.b((sx * 1.5, 0.1, -0.045), (0.9, 0.2, 0.03), CREAM, ENAMEL + GLOSS, 0.008)
    o.b((0, 2.4, 0), (4.1, 0.22, 0.2), SAGE, ENAMEL + GLOSS, 0.03, True, 2)
    o.b((0, 2.4, 0.102), (0.5, 0.05, 0.004), lin('fff3d6'), ENAMEL + NIGHT, 0)
    for name, sx in (('sinistra', -1), ('destra', 1)):
        d = o.kid(name, (sx * 0.5, 0, 0.03))
        d.b((sx * 0.5, 1.16, 0.03), (0.9, 2.1, 0.012), GLASSC, GLASS, 0, True)
        for x in (0.03, 0.97):
            d.b((sx * x, 1.15, 0.03), (0.06, 2.26, 0.04), CREAM, ENAMEL + GLOSS, 0.01)
        for y in (0.06, 2.24):
            d.b((sx * 0.5, y, 0.03), (1.0, 0.08, 0.04), CREAM, ENAMEL + GLOSS, 0.01)
        d.b((sx * 0.5, 1.1, 0.038), (0.5, 0.06, 0.004), CORAL, ENAMEL, 0)
    return o


# ───────────────────────── uscita ─────────────────────────

def flat(t):
    px, py, pz = t.pivot
    return [[round(v, 3) for x, y, z in part for v in (x - px, y - py, z - pz)] for part in t.solids]


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    built = [f() for f in THINGS]
    solid = {k.name: flat(k) for o in built for k in [o] + o.kids if k.solids}
    obs = [ob for o in built for ob in o.build()]
    K.OUT = OUT
    K.export(obs)
    with open(SOLID, 'w') as f:
        json.dump(solid, f, separators=(',', ':'))
    print(f'{SOLID}: {os.path.getsize(SOLID) / 1e3:.0f} kB')
