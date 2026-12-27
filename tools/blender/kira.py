# Kira, gattina nera di quattro mesi: volume, UV, manto, occhi, scheletro, pesi, esportazione.
# Uso: blender -b -P tools/blender/kira.py -- [--anteprima CARTELLA] [--solo-forma]
# Coordinate di lavoro come nel gioco: x sinistra della gatta, y alto, z muso. Metri.
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models', 'kira.glb'))
AYUMI = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'tex', 'ayumi.png'))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = ARGS[ARGS.index('--anteprima') + 1] if '--anteprima' in ARGS else None
SHAPE_ONLY = '--solo-forma' in ARGS

CELL = 0.0015  # passo della griglia del volume
PAD = 0.024  # oltre questa distanza una forma non si fonde più con le altre
TRIANGLES = 15000


def blender(p):
    """Dal sistema del gioco a quello di Blender (z alto, muso verso -y)."""
    return Vector((p[0], -p[2], p[1]))


# ───────────────────────── volume ─────────────────────────

class Field:
    """Distanza con segno su mezza griglia (x ≥ 0): la gatta a riposo è simmetrica."""

    def __init__(self, lo, hi):
        self.x = np.arange(0, hi[0] + CELL, CELL, dtype=np.float32)
        self.y = np.arange(lo[1], hi[1] + CELL, CELL, dtype=np.float32)
        self.z = np.arange(lo[2], hi[2] + CELL, CELL, dtype=np.float32)
        self.d = np.full((len(self.x), len(self.y), len(self.z)), 1.0, dtype=np.float32)

    def _box(self, lo, hi):
        cut = []
        for axis, a, b in zip((self.x, self.y, self.z), lo, hi):
            i = max(0, int(np.searchsorted(axis, a - PAD)))
            j = min(len(axis), int(np.searchsorted(axis, b + PAD)) + 1)
            cut.append(slice(i, max(i, j)))
        s = tuple(cut)
        return s, (self.x[s[0]][:, None, None], self.y[s[1]][None, :, None], self.z[s[2]][None, None, :])

    def add(self, shape, k=0.006):
        """Fonde una forma: k è la larghezza del raccordo. Se sta di lato si fonde anche con la gemella, o sulla mezzeria resterebbe una piega."""
        s, p = self._box(*shape.bounds)
        if 0 in self.d[s].shape:
            return
        for x in (p[0], -p[0]) if shape.aside else (p[0],):
            a, b = self.d[s], shape((x, p[1], p[2]))
            h = np.maximum(k - np.abs(a - b), 0) / k
            self.d[s] = np.minimum(a, b) - h * h * k * 0.25

    def cut(self, shape, k=0.002):
        """Scava una forma."""
        s, p = self._box(*shape.bounds)
        a, b = self.d[s], -shape(p)
        h = np.maximum(k - np.abs(a - b), 0) / k
        self.d[s] = np.maximum(a, b) + h * h * k * 0.25

    def full(self):
        return np.concatenate([self.d[:0:-1], self.d]), np.concatenate([-self.x[:0:-1], self.x])


def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=np.float32)


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=np.float32)


def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=np.float32)


class Ellipsoid:
    def __init__(self, c, r, turn=None):
        self.c, self.r = np.array(c, dtype=np.float32), np.array(r, dtype=np.float32)
        self.turn = turn
        m = float(self.r.max())
        self.bounds = (self.c - m, self.c + m)
        self.aside = self.c[0] > 1e-6

    def __call__(self, p):
        q = [p[i] - self.c[i] for i in range(3)]
        if self.turn is not None:  # nel sistema proprio della forma
            t = self.turn
            q = [q[0] * t[0, i] + q[1] * t[1, i] + q[2] * t[2, i] for i in range(3)]
        k0 = np.sqrt(sum((q[i] / self.r[i]) ** 2 for i in range(3)))
        k1 = np.sqrt(sum((q[i] / self.r[i] ** 2) ** 2 for i in range(3)))
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


class Cone:
    """Capsula con due raggi diversi; `flat` la schiaccia lungo assi propri (turn)."""

    def __init__(self, a, b, ra, rb, flat=(1, 1, 1), turn=None):
        self.a, self.b, self.ra, self.rb = np.array(a, dtype=np.float32), np.array(b, dtype=np.float32), ra, rb
        self.flat, self.turn = np.array(flat, dtype=np.float32), turn
        m = max(ra, rb)
        self.bounds = (np.minimum(self.a, self.b) - m, np.maximum(self.a, self.b) + m)
        self.aside = max(self.a[0], self.b[0]) > 1e-6

    def __call__(self, p):
        q = [p[i] - self.a[i] for i in range(3)]
        ba = self.b - self.a
        if self.turn is not None:
            t = self.turn
            q = [q[0] * t[0, i] + q[1] * t[1, i] + q[2] * t[2, i] for i in range(3)]
            ba = ba @ t
        q = [q[i] / self.flat[i] for i in range(3)]
        ba = ba / self.flat
        l2 = float(ba @ ba)
        rr = self.ra - self.rb
        a2, il2 = l2 - rr * rr, 1 / l2
        y = q[0] * ba[0] + q[1] * ba[1] + q[2] * ba[2]
        z = y - l2
        x2 = sum((q[i] * l2 - ba[i] * y) ** 2 for i in range(3))
        y2, z2 = y * y * l2, z * z * l2
        k = np.sign(rr) * rr * rr * x2
        d = (np.sqrt(x2 * a2 * il2) + y * rr) * il2 - self.ra
        d = np.where(np.sign(y) * a2 * y2 < k, np.sqrt(x2 + y2) * il2 - self.ra, d)
        d = np.where(np.sign(z) * a2 * z2 > k, np.sqrt(x2 + z2) * il2 - self.rb, d)
        return d * float(self.flat.min())


def spline(xs, ys, at):
    """Curva morbida per punti (Catmull-Rom), valutata in `at`."""
    xs, ys = np.asarray(xs, dtype=np.float64), np.asarray(ys, dtype=np.float64)
    i = np.clip(np.searchsorted(xs, at) - 1, 0, len(xs) - 2)
    t = np.clip((at - xs[i]) / (xs[i + 1] - xs[i]), 0, 1)
    slope = np.gradient(ys, xs)
    h = xs[i + 1] - xs[i]
    t2, t3 = t * t, t * t * t
    return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * slope[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * slope[i + 1]).astype(np.float32)


class Loft:
    """Tronco per sezioni: a ogni z il profilo di dorso, ventre e fianchi. `egg` stringe la sezione verso l'alto."""

    def __init__(self, stations, egg=0.0, power=2.0):
        s = np.array(stations, dtype=np.float64)
        self.s, self.egg, self.power, self.aside = s, egg, power, False
        self.bounds = (np.array([0, s[:, 2].min(), s[0, 0]], dtype=np.float32), np.array([s[:, 3].max(), s[:, 1].max(), s[-1, 0]], dtype=np.float32))

    def __call__(self, p):
        x, y, z = p
        zz = z.reshape(-1)
        top, bottom, wide = (spline(self.s[:, 0], self.s[:, i], zz)[None, None, :] for i in (1, 2, 3))
        cy, ry = (top + bottom) / 2, np.maximum((top - bottom) / 2, 1e-4)
        v = (y - cy) / ry
        rx = np.maximum(wide * (1 - self.egg * np.clip(v, -1.5, 1.5)), 1e-4)
        n = self.power
        radial = (np.abs(x / rx) ** n + np.abs(v) ** n) ** (1 / n)
        d = (radial - 1) * np.minimum(rx, ry)
        # Oltre le estremità la forma finisce
        z0, z1 = self.s[0, 0], self.s[-1, 0]
        beyond = np.maximum(np.maximum(z0 - z, z - z1), 0)
        return np.where(beyond > 0, np.sqrt(np.maximum(d, 0) ** 2 + beyond ** 2) + np.minimum(d, 0) * 0, d).astype(np.float32)


class Tube:
    """Coda: un'asse dritta e il raggio che cambia lungo di essa, senza giunture."""
    aside = False

    def __init__(self, a, direction, radii):
        self.a, self.to = np.array(a, dtype=np.float64), np.array(direction, dtype=np.float64)
        self.s = np.array(radii, dtype=np.float64)
        ends, m = np.array([self.a + self.to * t for t in self.s[[0, -1], 0]]), self.s[:, 1].max()
        self.bounds = (ends.min(axis=0) - m, ends.max(axis=0) + m)

    def __call__(self, p):
        q = [p[i] - self.a[i] for i in range(3)]
        t = sum(q[i] * self.to[i] for i in range(3))
        t = np.clip(t, self.s[0, 0], self.s[-1, 0])
        r = spline(self.s[:, 0], self.s[:, 1], t.reshape(-1)).reshape(t.shape)
        return np.sqrt(sum((q[i] - t * self.to[i]) ** 2 for i in range(3))).astype(np.float32) - r


def surface(d, xs, ys, zs):
    """Dal volume alla pelle a quadrilateri (surface nets)."""
    inside = d < 0
    shape = tuple(n - 1 for n in d.shape)
    total = np.zeros(shape + (3,), dtype=np.float32)
    count = np.zeros(shape, dtype=np.int16)
    grid = (xs, ys, zs)
    quads = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        lo = [slice(None)] * 3
        hi = [slice(None)] * 3
        lo[axis], hi[axis] = slice(0, -1), slice(1, None)
        a, b = d[tuple(lo)], d[tuple(hi)]
        crossing = inside[tuple(lo)] != inside[tuple(hi)]
        t = np.where(crossing, a / np.where(crossing, a - b, 1), 0).astype(np.float32)
        point = np.zeros(crossing.shape + (3,), dtype=np.float32)
        for i in range(3):
            g = grid[i]
            if i == axis:
                g = g[:-1]
            view = [1, 1, 1]
            view[i] = -1
            point[..., i] = g.reshape(view)
        point[..., axis] += t * CELL
        point *= crossing[..., None]
        # Ogni spigolo tocca quattro celle
        for du in (0, 1):
            for dv in (0, 1):
                src = [slice(None)] * 3
                src[u] = slice(du, d.shape[u] - 1 + du)
                src[v] = slice(dv, d.shape[v] - 1 + dv)
                total += point[tuple(src)]
                count += crossing[tuple(src)]
        # Un quadrilatero per spigolo attraversato, tra le quattro celle attorno
        inner = [slice(None)] * 3
        inner[u], inner[v] = slice(1, -1), slice(1, -1)
        where = np.argwhere(crossing[tuple(inner)])
        where[:, u] += 1
        where[:, v] += 1
        flip = inside[tuple(lo)][tuple(where.T)]
        corners = []
        for du, dv in ((-1, -1), (0, -1), (0, 0), (-1, 0)):
            c = where.copy()
            c[:, u] += du
            c[:, v] += dv
            corners.append(c)
        quads.append((corners, flip))
    used = count > 0
    index = np.full(shape, -1, dtype=np.int32)
    index[used] = np.arange(int(used.sum()))
    verts = total[used] / count[used][:, None]
    faces = []
    for corners, flip in quads:
        q = np.stack([index[tuple(c.T)] for c in corners], axis=1)
        q[~flip] = q[~flip][:, ::-1]
        faces.append(q)
    return verts, np.concatenate(faces)


# ───────────────────────── anatomia ─────────────────────────

# Testa: tutto è riferito al centro del cranio, così la si può spostare e ingrandire in blocco
HEAD_AT, HEAD_SIZE = np.array([0, 0.203, 0.106]), 1.56


def h(x, y, z):
    return tuple(HEAD_AT + HEAD_SIZE * np.array([x, y, z]))


def hr(*r):
    return tuple(HEAD_SIZE * x for x in r) if len(r) > 1 else HEAD_SIZE * r[0]


EYE_LOCAL = 0.0114  # raggio del bulbo, nello spazio della testa
EYE_RADIUS = hr(EYE_LOCAL)
EYE = (0.0152, -0.0025, 0.0136)  # centro del bulbo
EYE_TURN = 0.22  # quanto l'occhio guarda in fuori
EYE_OPEN = (0.0090, 0.0083)  # mezza larghezza e mezza altezza dell'apertura delle palpebre
NOSE = (0, -0.0128, 0.0352)
MOUTH = -0.0198  # altezza del taglio della bocca, nello spazio della testa
SHORT = 0.0050  # di quanto il muso è più corto di quello di una gatta vera
FUR = 0.013  # lunghezza del pelo più lungo, in metri: l'attributo `_fur` ne è la frazione
# Articolazioni a riposo (lato sinistro, x > 0): servono sia alla forma sia allo scheletro
J = {
    'hips': (0, 0.151, -0.047), 'rump': (0, 0.152, -0.095), 'spine2': (0, 0.152, -0.022), 'chest': (0, 0.152, 0.003),
    'neck1': (0, 0.158, 0.054), 'neck2': (0, 0.170, 0.066), 'head': (0, 0.182, 0.078), 'crown': h(0, 0.004, 0.030),
    'scapula': (0.014, 0.172, 0.036), 'shoulder': (0.021, 0.124, 0.064), 'elbow': (0.0225, 0.093, 0.036),
    'wrist': (0.0220, 0.031, 0.044), 'knuckle': (0.0220, 0.012, 0.051), 'claw': (0.0220, 0.004, 0.074),
    'hip': (0.021, 0.143, -0.074), 'knee': (0.0275, 0.097, -0.032), 'hock': (0.0250, 0.055, -0.096),
    'ball': (0.0250, 0.012, -0.087), 'toe': (0.0250, 0.004, -0.061),
    'tail': (0, 0.156, -0.101), 'ear': h(0.0205, 0.0185, -0.0050), 'eartip': h(0.0355, 0.0490, -0.0085),
    'eye': h(*EYE),
    'jaw': h(0, -0.0186, 0.0040), 'chin': h(0, -0.0244, 0.0340 - SHORT),
}
TAIL_BONES, TAIL_LENGTH = 7, 0.152
TAIL_DIR = np.array([0, -0.5, -1.0]) / math.hypot(0.5, 1.0)


def v(name, dx=0.0, dy=0.0, dz=0.0):
    p = J[name]
    return (p[0] + dx, p[1] + dy, p[2] + dz)


def build_volume():
    f = Field((0, -0.006, -0.30), (0.082, 0.325, 0.185))
    # Tronco: z, dorso, ventre, mezza larghezza. Torace profondo fino al gomito, vita appena rientrata, groppa morbida
    f.add(Loft([
        (-0.111, 0.151, 0.119, 0.014),
        (-0.101, 0.165, 0.102, 0.028),
        (-0.082, 0.175, 0.089, 0.038),
        (-0.056, 0.180, 0.081, 0.0435),
        (-0.028, 0.183, 0.076, 0.0455),
        (0.000, 0.183, 0.075, 0.0445),
        (0.028, 0.183, 0.076, 0.0410),
        (0.050, 0.179, 0.081, 0.036),
        (0.068, 0.172, 0.093, 0.028),
        (0.083, 0.160, 0.116, 0.014),
    ], egg=0.06, power=2.1), k=0.004)
    # Petto
    f.add(Ellipsoid((0, 0.126, 0.064), (0.027, 0.038, 0.025)), k=0.018)
    # Spalla: la scapola scivola sotto la pelle, il braccio scende dentro il torace
    f.add(Ellipsoid((0.0180, 0.146, 0.044), (0.0115, 0.036, 0.022), rot_x(-0.50)), k=0.022)
    f.add(Cone(J['shoulder'], J['elbow'], 0.0190, 0.0172), k=0.020)
    # Avambraccio morbido: da cucciola le zampe sono grosse quasi quanto al gomito
    f.add(Cone(J['elbow'], J['wrist'], 0.0172, 0.0142), k=0.014)
    f.add(Cone(J['wrist'], J['knuckle'], 0.0142, 0.0140), k=0.004)
    paw(f, J['knuckle'], 0.0)
    # Coscia larga e piatta che si fonde col fianco, gamba, tendine, garretto, piede
    f.add(Ellipsoid(v('hip', 0.0005, -0.024, 0.017), (0.0170, 0.041, 0.034), rot_x(-0.70)), k=0.024)
    f.add(Cone(v('hip', 0.002, -0.020, 0.018), J['knee'], 0.0215, 0.0178), k=0.024)
    f.add(Cone(J['knee'], J['hock'], 0.0178, 0.0128), k=0.014)
    f.add(Cone(v('knee', -0.001, -0.004, -0.022), v('hock', 0, 0.004, -0.003), 0.0145, 0.0100), k=0.012)
    f.add(Cone(J['hock'], J['ball'], 0.0130, 0.0136), k=0.004)
    paw(f, J['ball'], 0.0010)
    # Coda corta e folta, a carota: piena fino quasi in punta
    n = TAIL_LENGTH
    f.add(Tube(J['tail'], TAIL_DIR, [(-0.020, 0.0090), (0.000, 0.0140), (0.030, 0.0150), (n * 0.45, 0.0158), (n * 0.75, 0.0150), (n * 0.92, 0.0118), (n - 0.0075, 0.0078)]), k=0.012)
    # Collo più stretto della testa, che si allarga nelle spalle
    f.add(Cone((0, 0.146, 0.040), (0, 0.188, 0.084), 0.0365, 0.0320, flat=(0.92, 1, 1)), k=0.026)
    head(f)
    return f


def paw(f, at, wider):
    """Piedone tondo da cucciola, con le quattro dita appena segnate."""
    x, y, z = at
    f.add(Ellipsoid((x, y - 0.0015, z + 0.0060), (0.0160 + wider, 0.0112, 0.0185)), k=0.006)
    for side, ahead in ((-0.0108, 0.0128), (-0.0038, 0.0180), (0.0038, 0.0180), (0.0108, 0.0128)):
        f.add(Ellipsoid((x + side, y - 0.0048, z + ahead), (0.0056, 0.0066, 0.0084)), k=0.0028)


def head(f):
    # Cranio alto e tondo da cucciola, guance piene, muso corto, mento piccolo
    f.add(Ellipsoid(h(0, 0.0045, -0.0020), hr(0.0318, 0.0292, 0.0302)), k=0.014)
    f.add(Ellipsoid(h(0, 0.0095, 0.0105), hr(0.0225, 0.0170, 0.0160)), k=0.012)
    f.add(Ellipsoid(h(0.0185, -0.0118, 0.0060), hr(0.0165, 0.0136, 0.0168)), k=0.012)
    f.add(Cone(h(0, 0.0000, 0.0190), h(0, -0.0100, 0.0355 - SHORT), hr(0.0086), hr(0.0054)), k=0.010)
    f.add(Ellipsoid(h(0, -0.0168, 0.0200 - SHORT * 0.6), hr(0.0150, 0.0092, 0.0145)), k=0.010)
    f.add(Ellipsoid(h(0.0058, -0.0164, 0.0312 - SHORT), hr(0.0082, 0.0064, 0.0080)), k=0.0045)
    f.add(Ellipsoid(h(0, -0.0236, 0.0275 - SHORT), hr(0.0064, 0.0042, 0.0074)), k=0.004)
    f.add(Ellipsoid(h(NOSE[0], NOSE[1] + 0.0008, NOSE[2] - 0.0022), hr(0.0050, 0.0034, 0.0032)), k=0.003)
    # Orecchie grandi, spesse alla base e dalla punta tonda: un cono schiacciato girato un po' in fuori, scavato sul davanti
    turn = rot_y(0.50)
    base, tip = np.array(J['ear']), np.array(J['eartip'])
    lift = (tip - base) / np.linalg.norm(tip - base)
    f.add(Cone(base - lift * 0.004, tip, hr(0.0212), hr(0.0056), flat=(1, 1, 0.50), turn=turn), k=0.006)
    front = turn @ np.array([0, 0, 0.0062], dtype=np.float32)
    f.cut(Cone(base + front + lift * 0.009, tip + front * 0.62 - lift * 0.012, hr(0.0142), hr(0.0022), flat=(1, 1, 0.46), turn=turn), k=0.003)
    # Palpebre: una pelle sottile attorno al bulbo, aperta larga e tonda con l'angolo esterno appena più alto
    look = rot_y(EYE_TURN)
    eye = np.array(J['eye'])
    f.add(Ellipsoid(tuple(eye), (EYE_RADIUS * 1.10,) * 3), k=0.007)
    f.cut(Ellipsoid(tuple(eye + look @ np.array([0.0004, 0, EYE_RADIUS])), hr(EYE_OPEN[0], EYE_OPEN[1], 0.0085), look @ rot_z(0.14)), k=0.0012)
    # Narici
    f.cut(Ellipsoid(h(0.0021, NOSE[1] - 0.0004, NOSE[2] + 0.0010), hr(0.0009, 0.0006, 0.0014), rot_z(0.5)), k=0.0005)


def build_eyes():
    """Due calotte dietro le palpebre. Le UV sono un disco attorno all'asse dello sguardo: iride e pupilla le disegna il materiale."""
    rings, around, spread = 8, 20, math.radians(72)
    verts, faces, uvs = [], [], []
    for side in (1, -1):
        turn = rot_y(EYE_TURN * side)
        centre = np.array(J['eye']) * (side, 1, 1)
        first = len(verts)
        verts.append(centre + turn @ np.array([0, 0, EYE_RADIUS]))
        uvs.append((0.5, 0.5))
        for i in range(1, rings + 1):
            a = spread * i / rings
            for j in range(around):
                b = 2 * math.pi * j / around
                verts.append(centre + turn @ (EYE_RADIUS * np.array([math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a)])))
                uvs.append((0.5 + 0.5 * i / rings * math.cos(b), 0.5 + 0.5 * i / rings * math.sin(b)))
        for j in range(around):
            faces.append((first, first + 1 + j, first + 1 + (j + 1) % around))
        for i in range(rings - 1):
            for j in range(around):
                a, b = first + 1 + i * around + j, first + 1 + i * around + (j + 1) % around
                faces.append((a, a + around, b + around, b))
    eyes = new_object('Occhi', verts, faces)
    layer = eyes.data.uv_layers.new(name='UVMap')
    for loop in eyes.data.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    for p in eyes.data.polygons:
        p.use_smooth = True
    return eyes


# ───────────────────────── mesh ─────────────────────────

def new_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([blender(p) for p in verts], [], [tuple(int(i) for i in q) for q in faces])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def build_body():
    f = build_volume()
    d, xs = f.full()
    verts, faces = surface(d, xs, f.y, f.z)
    body = new_object('Kira', verts, faces)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Toglie la scalettatura della griglia senza sgonfiare la forma
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(body.data)
    bm.free()
    activate(body)
    fine = len(body.data.polygons) * 2
    mod = body.modifiers.new('decimate', 'DECIMATE')
    mod.ratio = TRIANGLES / fine
    mod.use_symmetry = True
    mod.symmetry_axis = 'X'
    bpy.ops.object.modifier_apply(modifier=mod.name)
    body.data.validate()
    for p in body.data.polygons:
        p.use_smooth = True
    measure(body.data)
    print(f'pelle: {fine} triangoli fini, {sum(len(p.vertices) - 2 for p in body.data.polygons)} dopo')
    return body


def measure(mesh):
    """Misure sul modello finito, in metri."""
    p = np.array([(q.co.x, q.co.z, -q.co.y) for q in mesh.vertices])
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    withers = y[(z > J['scapula'][2] - 0.035) & (z < J['scapula'][2] - 0.015)].max()
    chest = z[(y > 0.10) & (y < 0.125) & (x < 0.012)].max()
    rump = z[(y > 0.10) & (y < 0.13) & (x > 0.02)].min()
    skull = (z > J['head'][2] + 0.012) & (y < J['eye'][1] + 0.008) & (y > J['head'][1])
    wide = 2 * x[skull].max()
    print(f'misure: garrese {withers:.3f}, tronco {chest - rump:.3f}, testa larga {wide:.3f} (rapporto {wide / (chest - rump):.2f}), '
          f'alta con le orecchie {y.max():.3f}, dal naso alla punta della coda {z.max() - z.min():.3f}')


# ───────────────────────── anteprime ─────────────────────────

VIEWS = {
    # nome: (da dove guarda, verso dove, larghezza inquadrata)
    'fianco': ((1, 0.13, -0.05), (0, 0.13, -0.05), 0.48),
    'fronte': ((0, 0.13, 1), (0, 0.13, 0), 0.38),
    'tre quarti': ((0.62, 0.28, 0.75), (0, 0.125, -0.02), 0.52),
    'retro': ((-0.5, 0.22, -0.85), (0, 0.125, -0.02), 0.52),
    'alto': ((0.001, 1, -0.05), (0, 0, -0.05), 0.60),
    'testa': ((0.5, 0.26, 0.9), (0, 0.205, 0.118), 0.18),
    'muso': ((0, 0.2, 1), (0, 0.205, 0.118), 0.17),
    'profilo': ((1, 0.2, 0.118), (0, 0.205, 0.118), 0.18),
}


def camera_at(eye, target, width):
    data = bpy.data.cameras.new('cam')
    data.type = 'ORTHO'
    data.ortho_scale = width
    data.clip_start, data.clip_end = 0.01, 10
    cam = bpy.data.objects.new('cam', data)
    bpy.context.scene.collection.objects.link(cam)
    e, t = blender(eye), blender(target)
    cam.location = t + (e - t).normalized() * 2
    cam.rotation_euler = (t - e).to_track_quat('-Z', 'Y').to_euler()
    return cam


def render_views(folder, tag, names=tuple(VIEWS), size=(560, 420), flat=False, textured=False):
    """Rende le viste e le monta in un solo foglio."""
    os.makedirs(folder, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.image_settings.file_format = 'PNG'
    scene.render.film_transparent = False
    shading = scene.display.shading
    shading.light = 'FLAT' if flat else 'STUDIO'
    shading.color_type = 'SINGLE' if flat else 'TEXTURE' if textured else 'MATERIAL'
    shading.single_color = (0.004, 0.004, 0.005)
    shading.show_cavity = not flat
    shading.cavity_type = 'BOTH'
    shading.show_shadows = False
    shading.show_specular_highlight = True
    scene.view_settings.view_transform = 'Standard'
    world = scene.world or bpy.data.worlds.new('w')
    scene.world = world
    world.color = (0.55, 0.6, 0.6)
    tiles = []
    for name in names:
        cam = camera_at(*VIEWS[name])
        scene.camera = cam
        path = os.path.join(folder, f'_{tag}_{name}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(size[1], size[0], 4)
        tiles.append(px)
        bpy.data.images.remove(img)
        os.remove(path)
        bpy.data.objects.remove(cam)
    cols = 2 if len(tiles) <= 4 else 3 if len(tiles) <= 6 else 4
    rows = -(-len(tiles) // cols)
    sheet = np.ones((rows * size[1], cols * size[0], 4), dtype=np.float32)
    for i, t in enumerate(tiles):
        r, c = rows - 1 - i // cols, i % cols
        sheet[r * size[1]:(r + 1) * size[1], c * size[0]:(c + 1) * size[0]] = t
    out = bpy.data.images.new('sheet', sheet.shape[1], sheet.shape[0])
    out.pixels.foreach_set(sheet.reshape(-1))
    out.filepath_raw = os.path.join(folder, f'{tag}.png')
    out.file_format = 'PNG'
    out.save()
    bpy.data.images.remove(out)


# ───────────────────────── manto ─────────────────────────

SIDE = 1024


def noise(p, scale, seed=0):
    """Rumore morbido nello spazio, tra 0 e 1: lo stesso su entrambi i lati di una cucitura delle UV."""
    q = p / scale
    cell = np.floor(q).astype(np.int64)
    t = (q - cell).astype(np.float32)
    t = t * t * (3 - 2 * t)
    out = np.zeros(len(p), dtype=np.float32)
    for corner in range(8):
        o = np.array([corner & 1, corner >> 1 & 1, corner >> 2 & 1])
        c = (cell + o).astype(np.uint32)
        n = c[:, 0] * np.uint32(73856093) ^ c[:, 1] * np.uint32(19349663) ^ c[:, 2] * np.uint32(83492791) ^ np.uint32(seed * 2654435761 & 0xffffffff)
        n = (n ^ (n >> np.uint32(13))) * np.uint32(1274126177)
        n = (n ^ (n >> np.uint32(16))) & np.uint32(0xffff)
        w = np.prod(np.where(o == 1, t, 1 - t), axis=1)
        out += w * n.astype(np.float32) / 65535
    return out


def clouds(p, scale, seed=0, octaves=3):
    total, weight = np.zeros(len(p), dtype=np.float32), 0.0
    for i in range(octaves):
        total += noise(p, scale / 2 ** i, seed + i * 17) * 0.5 ** i
        weight += 0.5 ** i
    return total / weight


def ramp(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def texel_map(mesh):
    """Per ogni punto della texture, la posizione e la normale sulla pelle (nel sistema del gioco)."""
    pos = np.zeros((SIDE, SIDE, 3), dtype=np.float32)
    nor = np.zeros((SIDE, SIDE, 3), dtype=np.float32)
    hit = np.zeros((SIDE, SIDE), dtype=bool)
    uv = mesh.uv_layers.active.data
    to_game = lambda q: (q.x, q.z, -q.y)
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        t = np.array([uv[i].uv[:] for i in tri.loops], dtype=np.float64) * SIDE - 0.5
        p = np.array([to_game(mesh.vertices[i].co) for i in tri.vertices], dtype=np.float32)
        n = np.array([to_game(mesh.vertices[i].normal) for i in tri.vertices], dtype=np.float32)
        x0, y0 = np.floor(t.min(axis=0) - 1).astype(int).clip(0, SIDE - 1)
        x1, y1 = np.ceil(t.max(axis=0) + 1).astype(int).clip(0, SIDE - 1)
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        e1, e2 = t[1] - t[0], t[2] - t[0]
        area = e1[0] * e2[1] - e1[1] * e2[0]
        if abs(area) < 1e-9:
            continue
        dx, dy = gx - t[0, 0], gy - t[0, 1]
        b = (dx * e2[1] - dy * e2[0]) / area
        c = (dy * e1[0] - dx * e1[1]) / area
        a = 1 - b - c
        # Un po' oltre il bordo del triangolo: copre le cuciture
        inside = (a > -0.6) & (b > -0.6) & (c > -0.6)
        exact = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6)
        keep = inside & (exact | ~hit[gy, gx])
        w = np.stack([a, b, c], axis=-1)[keep].astype(np.float32)
        pos[gy[keep], gx[keep]] = w @ p
        nor[gy[keep], gx[keep]] = w @ n
        hit[gy[keep], gx[keep]] |= exact[keep]
        hit[gy[keep], gx[keep]] |= True
    return pos, nor, hit


def srgb(hex_colour):
    return np.array([int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)


def fur_flow(p, n):
    """Il verso del pelo: dalla testa alla coda, giù per le zampe, a raggiera dal naso. Con quanto è sdraiato sulla pelle e le coordinate lungo e attraverso."""
    y, z = p[:, 1], p[:, 2]
    tail = np.array(J['tail'], dtype=np.float32)
    flow = np.tile(np.array([0, -0.2, -1], dtype=np.float32), (len(p), 1))
    flow[y < 0.085] = (0, -1, -0.1)
    flow[z < tail[2] - 0.01] = TAIL_DIR
    face = z > J['head'][2]
    away = p[face] - np.array(h(0, -0.008, 0.036 - SHORT), dtype=np.float32)
    flow[face] = away / np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-6)
    flow /= np.maximum(np.linalg.norm(flow, axis=1, keepdims=True), 1e-6)
    # Dove il pelo punta contro la pelle il segno diventerebbe un puntino: lì si spegne
    lying = ramp(np.abs((flow * n).sum(axis=1)), 0.75, 0.4)
    along = (p * flow).sum(axis=1, keepdims=True)
    return flow, lying, along, p - flow * along


def details(p, n):
    """Dove stanno interno dell'orecchio, naso, bordo dell'occhio e taglio della bocca (che si vede quando la mandibola scende)."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    ear_in = ramp(y, J['ear'][1] + 0.002, J['ear'][1] + 0.010) * ramp(x, J['ear'][0] - 0.016, J['ear'][0] - 0.008) * ramp(n[:, 2] * 0.88 + np.abs(n[:, 0]) * 0.48, 0.45, 0.8)
    eye = np.linalg.norm(np.stack([x, y, z], axis=1) - np.array(J['eye'], dtype=np.float32), axis=1)
    rim = ramp(eye, EYE_RADIUS + 0.0045, EYE_RADIUS + 0.0015)
    local = (p - HEAD_AT.astype(np.float32)) / HEAD_SIZE
    side, up, front = x / HEAD_SIZE, local[:, 1], local[:, 2]
    # Tartufo a triangolo: largo sopra, a punta sotto
    height = (up - NOSE[1] + 0.0036) / 0.0060
    nose = ramp(side - 0.0006 - 0.0036 * np.clip(height, 0, 1), 0.0007, -0.0003) * ramp(height, -0.05, 0.12) * ramp(height, 1.15, 0.95) * ramp(front, 0.0350 - SHORT, 0.0372 - SHORT)
    # Bocca a omega, con il solco che scende dal naso
    line = MOUTH - 0.0011 * np.sin(np.pi * np.clip(side / 0.0095, 0, 1))
    mouth = ramp(np.abs(up - line), 0.0010, 0.0003) * ramp(front, 0.014, 0.020) * ramp(side, 0.0098, 0.0065)
    groove = ramp(side, 0.0008, 0.0002) * ramp(up, MOUTH - 0.0002, MOUTH + 0.0004) * ramp(up, NOSE[1] - 0.0026, NOSE[1] - 0.0034) * ramp(front, 0.030 - SHORT, 0.034 - SHORT)
    mouth = np.maximum(mouth, groove * 0.8)
    return ear_in, nose, rim, mouth


def paint_ayumi(pos, nor):
    """Avorio con poche chiazze grigie dai bordi sfrangiati lungo il pelo: una copre occhio e orecchio sinistri. Colori in sRGB."""
    p, n = pos.reshape(-1, 3), nor.reshape(-1, 3)
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    y = p[:, 1]
    ivory, cool, grey, dark, pale = srgb('#ece5d6'), srgb('#d6dbe0'), srgb('#868a91'), srgb('#62666f'), srgb('#a3a6ab')
    # Mai bianco puro: masse larghe appena più fredde, il sotto in ombra azzurrina
    colour = ivory + (cool - ivory) * (ramp(clouds(p, 0.085, 3, 2), 0.42, 0.8) * 0.5)[:, None]
    colour += (cool * 0.93 - colour) * (ramp(n[:, 1], -0.1, -0.9) * ramp(y, 0.03, 0.08) * 0.7)[:, None]
    flow, lying, along, across = fur_flow(p, n)
    broad = clouds(across * 3.5 + flow * along * 0.8, 0.03, 41, 2)
    # Le chiazze: messe a mano, centro e raggi nello spazio della gatta (x positivo = lato sinistro)
    tail = np.array(J['tail'])
    ear = (np.array(J['ear']) + np.array(J['eartip'])) / 2
    blobs = [
        (h(0.021, 0.010, 0.006), hr(0.023, 0.027, 0.032)), (ear, hr(0.019, 0.026, 0.014)),
        ((-0.012, 0.176, -0.028), (0.046, 0.030, 0.052)), ((0.042, 0.122, -0.088), (0.030, 0.042, 0.036)), ((-0.038, 0.128, 0.052), (0.020, 0.026, 0.022)),
        (tail + TAIL_DIR * TAIL_LENGTH * 0.42, (0.034, 0.034, 0.034)), (tail + TAIL_DIR * TAIL_LENGTH * 0.95, (0.034, 0.034, 0.034)),
    ]
    near = np.full(len(p), 9.0, dtype=np.float32)
    for centre, radii in blobs:
        near = np.minimum(near, np.linalg.norm((p - np.array(centre, dtype=np.float32)) / np.array(radii, dtype=np.float32), axis=1))
    # Il bordo si sfrangia lungo il pelo, come un colpo di pennello asciutto
    fray = clouds(across * 7 + flow * along * 1.1, 0.02, 57, 2) - 0.5
    patch = ramp(near + fray * 0.6 + (clouds(p, 0.03, 71, 2) - 0.5) * 0.3, 1.04, 0.90)
    inside = grey + (pale - grey) * ramp(broad, 0.6, 0.75)[:, None] * 0.5
    inside += (dark - inside) * (ramp(broad, 0.36, 0.28) * 0.55 + ramp(near, 0.5, 0.0) * 0.2)[:, None]
    colour += (inside - colour) * patch[:, None]
    ear_in, nose, rim, mouth = details(p, n)
    colour += (srgb('#d8b0a6') - colour) * ear_in[:, None] * 0.62
    colour += (srgb('#c8958f') - colour) * nose[:, None]
    colour += (srgb('#5a5354') - colour) * rim[:, None] * 0.7
    colour += (srgb('#86605f') - colour) * mouth[:, None] * 0.8
    return np.clip(colour, 0, 1).reshape(SIDE, SIDE, 3)


def paint_kira(pos, nor):
    """Nero caldo quasi uniforme (le ciocche le fa il pelo), riflesso freddo sul dorso, naso e bocca malva perché si leggano. Colori in sRGB."""
    p, n = pos.reshape(-1, 3), nor.reshape(-1, 3)
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    base, light, deep = srgb('#17191e'), srgb('#2f3439'), srgb('#0c0d11')
    petrol, warm_tone = srgb('#1b3644'), srgb('#25232a')
    # Masse: larghe, lente
    mass = clouds(p, 0.085, 3, 2)
    colour = base + (light - base) * ramp(mass, 0.45, 0.82)[:, None] * 0.25
    colour += (deep - colour) * ramp(mass, 0.48, 0.22)[:, None] * 0.25
    # Il dorso prende il cielo, il ventre e l'interno delle zampe restano scuri, appena caldi
    up = n[:, 1]
    sky = ramp(up, 0.1, 0.9) * (0.45 + 0.55 * clouds(p, 0.06, 11, 2))
    colour += (petrol - colour) * sky[:, None] * 0.6
    warm = ramp(clouds(p, 0.07, 23, 2), 0.5, 0.8) * ramp(up, 0.3, -0.5)
    colour += (warm_tone - colour) * warm[:, None] * 0.15
    under = ramp(up, -0.2, -0.9) * ramp(y, 0.03, 0.08)
    colour += (deep - colour) * under[:, None] * 0.6
    flow, lying, along, across = fur_flow(p, n)
    face = z > J['head'][2]
    broad = clouds(across * 3.5 + flow * along * 0.8, 0.03, 41, 2)
    stroke = ramp(broad, 0.70, 0.74) * lying
    colour += (light * 1.1 + petrol * 0.25 * sky[:, None] - colour) * stroke[:, None] * 0.06
    colour += (deep - colour) * (ramp(broad, 0.27, 0.23) * lying)[:, None] * 0.06
    lines = clouds(across * 9 + flow * along, 0.02, 31, 2)
    where = lying * np.maximum.reduce([
        ramp(z, J['tail'][2] + 0.01, J['tail'][2] - 0.03),  # coda
        ramp(z, J['chest'][2] + 0.05, J['chest'][2] + 0.075) * ramp(y, 0.165, 0.13) * ramp(z, J['head'][2] + 0.02, J['head'][2] - 0.01),  # petto
        ramp(x, 0.018, 0.032) * face * ramp(y, J['eye'][1] + 0.004, J['eye'][1] - 0.01),  # guance
    ])
    colour += (light * 1.08 - colour) * (ramp(lines, 0.60, 0.66) * where)[:, None] * 0.2
    colour += (deep - colour) * (ramp(lines, 0.36, 0.31) * where)[:, None] * 0.2
    ear_in, nose, rim, mouth = details(p, n)
    colour += (srgb('#34292c') - colour) * ear_in[:, None] * 0.6
    colour += (srgb('#5c474c') - colour) * nose[:, None]
    colour += (srgb('#070608') - colour) * rim[:, None]
    colour += (srgb('#6e5a5c') - colour) * mouth[:, None] * 0.9
    return np.clip(colour, 0, 1).reshape(SIDE, SIDE, 3)


def fur_length(mesh):
    """Quanto è lungo il pelo in ogni vertice, da 0 a 1 (per FUR metri): corto su muso, zampe e orecchie, lungo su guance, petto, pancia e coda, nullo su naso, cuscinetti e bordo degli occhi."""
    p = np.array([(q.co.x, q.co.z, -q.co.y) for q in mesh.vertices], dtype=np.float32)
    n = np.array([(q.normal.x, q.normal.z, -q.normal.y) for q in mesh.vertices], dtype=np.float32)
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    tail, head_z = np.array(J['tail'], dtype=np.float32), J['head'][2]
    long = np.full(len(p), 0.55, dtype=np.float32)
    mix = lambda to, w: long + (to - long) * np.clip(w, 0, 1)
    long = mix(0.80, ramp(n[:, 1], -0.1, -0.7) * ramp(y, 0.055, 0.075))  # pancia
    long = mix(0.80, ramp(z, -0.04, -0.07) * ramp(n[:, 2], -0.2, -0.7) * ramp(y, 0.07, 0.10))  # dietro le cosce
    long = mix(1.00, ramp(z, 0.035, 0.06) * ramp(y, 0.175, 0.15) * ramp(y, 0.085, 0.105) * ramp(n[:, 2], -0.1, 0.4))  # petto
    long = mix(0.85, ramp(z, 0.03, 0.05) * ramp(z, head_z + 0.012, head_z - 0.006) * ramp(y, 0.12, 0.15) * ramp(y, 0.178, 0.160))  # collare
    long = mix(0.46, ramp(y, 0.095, 0.060))  # zampe
    long = mix(0.36, ramp(y, 0.030, 0.016))  # piedi
    along = (p - tail) @ TAIL_DIR.astype(np.float32)
    long = mix(1.00, ramp(along, 0.004, 0.035) * ramp(z, tail[2] + 0.004, tail[2] - 0.012))  # coda
    long = mix(0.72, ramp(along, TAIL_LENGTH * 0.8, TAIL_LENGTH) * ramp(z, tail[2] + 0.004, tail[2] - 0.012))
    # Testa: nello spazio proprio
    local = (p - HEAD_AT.astype(np.float32)) / HEAD_SIZE
    side, up, front = x / HEAD_SIZE, local[:, 1], local[:, 2]
    face = ramp(z + (y - J['head'][1]) * 0.6, head_z + 0.006, head_z + 0.022)
    long = mix(0.46, face)
    long = mix(1.00, face * ramp(side, 0.016, 0.026) * ramp(up, 0.000, -0.010) * ramp(front, 0.024, 0.012))  # guance
    long = mix(0.30, face * ramp(front, 0.012, 0.022) * ramp(side, 0.022, 0.012) * ramp(up, 0.006, -0.004))  # tra gli occhi e sul muso
    long = mix(0.16, face * ramp(front, 0.020, 0.027) * ramp(side, 0.016, 0.010) * ramp(up, -0.006, -0.012))  # labbra e mento
    ear = ramp(up, 0.020, 0.030) * ramp(side, 0.006, 0.014)
    long = mix(0.20, ear)
    long = mix(0.42, ear * ramp(n[:, 2] * 0.88 + np.abs(n[:, 0]) * 0.48, 0.45, 0.8) * ramp(up, 0.040, 0.028))  # ciuffi dentro l'orecchio
    ear_in, nose, rim, mouth = details(p, n)
    eye = np.linalg.norm(np.stack([x, y, z], axis=1) - np.array(J['eye'], dtype=np.float32), axis=1)
    long *= ramp(eye, EYE_RADIUS * 1.10 + 0.0015, EYE_RADIUS * 1.10 + 0.0085) * 0.8 + 0.2
    long *= ramp(eye, EYE_RADIUS * 1.10 + 0.0002, EYE_RADIUS * 1.10 + 0.0030)
    long *= 1 - np.maximum(ramp(nose, 0.0, 0.25), ramp(mouth, 0.2, 0.7))
    long *= 1 - ramp(n[:, 1], -0.55, -0.85) * ramp(y, 0.014, 0.008)  # cuscinetti
    return np.clip(long, 0, 1)


def build_coat(body):
    activate(body)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.004, area_weight=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    pos, nor, hit = texel_map(body.data)
    body.data.attributes.new('_fur', 'FLOAT', 'POINT').data.foreach_set('value', fur_length(body.data))
    # Ayumi ha la stessa pelle: cambia solo il dipinto
    other = paint_ayumi(pos, nor)
    other[~hit] = srgb('#ece5d6')
    sister = bpy.data.images.new('ayumi', SIDE, SIDE, alpha=False)
    sister.pixels.foreach_set(np.concatenate([other, np.ones((SIDE, SIDE, 1), dtype=np.float32)], axis=-1).reshape(-1).astype(np.float32))
    sister.file_format = 'PNG'
    sister.filepath_raw = AYUMI
    os.makedirs(os.path.dirname(AYUMI), exist_ok=True)
    sister.save()
    rgb = paint_kira(pos, nor)
    rgb[~hit] = srgb('#17191e')
    image = bpy.data.images.new('manto', SIDE, SIDE, alpha=False)
    rgba = np.concatenate([rgb, np.ones((SIDE, SIDE, 1), dtype=np.float32)], axis=-1)
    image.pixels.foreach_set(rgba.reshape(-1).astype(np.float32))
    image.file_format = 'PNG'
    image.pack()
    coat = bpy.data.materials.new('manto')
    coat.use_nodes = True
    shader = coat.node_tree.nodes['Principled BSDF']
    node = coat.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    coat.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = 0.8
    coat.diffuse_color = (0.16, 0.15, 0.16, 1)
    body.data.materials[0] = coat
    return image


# ───────────────────────── scheletro ─────────────────────────

def bones():
    """Nome, perno, punta, genitore. Il perno è il punto attorno a cui l'osso ruota."""
    b = [
        ('hips', J['hips'], J['rump'], None),
        ('spine1', J['hips'], J['spine2'], 'hips'),
        ('spine2', J['spine2'], J['chest'], 'spine1'),
        ('chest', J['chest'], J['neck1'], 'spine2'),
        ('neck1', J['neck1'], J['neck2'], 'chest'),
        ('neck2', J['neck2'], J['head'], 'neck1'),
        ('head', J['head'], J['crown'], 'neck2'),
        ('jaw', J['jaw'], J['chin'], 'head'),
    ]
    tail = np.array(J['tail'])
    step = TAIL_LENGTH / TAIL_BONES
    for i in range(TAIL_BONES):
        b.append((f'tail{i + 1}', tuple(tail + TAIL_DIR * step * i), tuple(tail + TAIL_DIR * step * (i + 1)), f'tail{i}' if i else 'hips'))
    for side, s in (('L', 1), ('R', -1)):
        m = lambda name: (J[name][0] * s, J[name][1], J[name][2])
        b += [
            (f'ear{side}', m('ear'), m('eartip'), 'head'),
            (f'scapula{side}', m('scapula'), m('shoulder'), 'chest'),
            (f'arm{side}', m('shoulder'), m('elbow'), f'scapula{side}'),
            (f'forearm{side}', m('elbow'), m('wrist'), f'arm{side}'),
            (f'hand{side}', m('wrist'), m('knuckle'), f'forearm{side}'),
            (f'fingers{side}', m('knuckle'), m('claw'), f'hand{side}'),
            (f'thigh{side}', m('hip'), m('knee'), 'hips'),
            (f'shin{side}', m('knee'), m('hock'), f'thigh{side}'),
            (f'foot{side}', m('hock'), m('ball'), f'shin{side}'),
            (f'toes{side}', m('ball'), m('toe'), f'foot{side}'),
        ]
    return b


def build_rig(body, eyes):
    data = bpy.data.armatures.new('Scheletro')
    rig = bpy.data.objects.new('Scheletro', data)
    bpy.context.scene.collection.objects.link(rig)
    activate(rig)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, a, b, parent in bones():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = blender(a), blender(b)
        if parent:
            bone.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    # Pesi dal calore: la pelle segue l'osso che "vede", non solo il più vicino
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    # La mandibola non la decide il calore: prenderebbe gola e guance
    jaw = body.vertex_groups['jaw'].index
    only = [vert.index for vert in body.data.vertices if vert.groups and all(g.group == jaw for g in vert.groups)]
    body.vertex_groups['head'].add(only, 1.0, 'REPLACE')
    body.vertex_groups['jaw'].remove(range(len(body.data.vertices)))
    bare = sum(1 for vert in body.data.vertices if not vert.groups)
    if bare:
        raise RuntimeError(f'{bare} vertici senza pesi')
    soften_folds(body)
    refine_weights(body)
    activate(body)
    bpy.ops.object.vertex_group_limit_total(limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    # Gli occhi stanno nella testa
    group = eyes.vertex_groups.new(name='head')
    group.add(range(len(eyes.data.vertices)), 1.0, 'REPLACE')
    bpy.ops.object.select_all(action='DESELECT')
    eyes.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    return rig


def soften_folds(body):
    """Ascella e inguine: le ossa delle zampe non devono tirarsi dietro il fianco, e tra zampa e tronco il passaggio è graduale."""
    names = [g.name for g in body.vertex_groups]
    col = {name: i for i, name in enumerate(names)}
    mesh = body.data
    w = np.zeros((len(mesh.vertices), len(names)), dtype=np.float64)
    for vert in mesh.vertices:
        for g in vert.groups:
            w[vert.index, g.group] = g.weight
    w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
    p = np.array([(q.co.x, q.co.z, -q.co.y) for q in mesh.vertices])
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    # Ogni osso di zampa tiene la pelle entro un raggio dal proprio asse e la lascia sfumando: pancia, petto e fianco restano alla colonna
    reach = {
        'arm': ('shoulder', 'elbow', 0.016, 0.032), 'forearm': ('elbow', 'wrist', 0.013, 0.026),
        'thigh': ('hip', 'knee', 0.022, 0.050), 'shin': ('knee', 'hock', 0.014, 0.028),
    }
    # Sopra il perno la pelle girerebbe al contrario della zampa e spunterebbe dal dorso
    above = {'arm': 1 - ramp(y, J['shoulder'][1] + 0.004, J['shoulder'][1] + 0.022), 'thigh': 1 - ramp(y, J['hip'][1] - 0.004, J['hip'][1] + 0.016)}
    for side, s in (('L', 1), ('R', -1)):
        same = ramp(x * s, -0.004, 0.004)
        for name, (start, end, near, far) in reach.items():
            a, b = (np.array(J[k]) * (s, 1, 1) for k in (start, end))
            along = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
            away = np.linalg.norm(p - a - along[:, None] * (b - a), axis=1)
            w[:, col[name + side]] *= ramp(away, far, near) * same * above.get(name, 1)
    # Quello che le zampe lasciano lo prende il tratto di colonna lì sopra
    spine = np.select([z > J['chest'][2], z > J['spine2'][2], z > J['hips'][2]], [col['chest'], col['spine2'], col['spine1']], col['hips'])
    w[np.arange(len(w)), spine] += np.maximum(1 - w.sum(axis=1), 0) * ramp(y, 0.050, 0.066)
    # Qualche passata di levigatura su tronco e attacco delle zampe
    edges = np.array([e.vertices[:] for e in mesh.edges])
    trunk = (y > 0.055) & (z < J['head'][2] - 0.005) & (z > J['tail'][2])
    for _ in range(9):
        total, count = np.zeros_like(w), np.zeros(len(w))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(total, edges[:, a], w[edges[:, b]])
            np.add.at(count, edges[:, a], 1)
        w[trunk] = (w[trunk] + total[trunk] / np.maximum(count[trunk], 1)[:, None]) / 2
    w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
    for i, group in enumerate(body.vertex_groups):
        group.remove(range(len(w)))
        for index in np.nonzero(w[:, i] > 0.004)[0]:
            group.add([int(index)], float(w[index, i]), 'REPLACE')


def refine_weights(body):
    """La testa è rigida: muso, orecchie alla base e mento non devono seguire il collo."""
    groups = {g.name: g for g in body.vertex_groups}
    head_z = J['head'][2]
    for vert in body.data.vertices:
        z, y = -vert.co.y, vert.co.z
        solid = float(ramp(np.float32(z + (y - J['head'][1]) * 0.6), head_z + 0.004, head_z + 0.022))
        if solid <= 0:
            continue
        for g in vert.groups:
            name = body.vertex_groups[g.group].name
            if not name.startswith('ear') and name != 'head':
                g.weight *= 1 - solid
        rest = sum(g.weight for g in vert.groups if body.vertex_groups[g.group].name != 'head')
        groups['head'].add([vert.index], max(0.0, 1 - rest), 'REPLACE')
    # Mandibola: il mento sotto il taglio della bocca, sfumando verso gola e guance
    for vert in body.data.vertices:
        x, y, z = (np.array((vert.co.x, vert.co.z, -vert.co.y)) - HEAD_AT) / HEAD_SIZE
        share = float(ramp(np.float32(y), MOUTH + 0.0008, MOUTH - 0.0022) * ramp(np.float32(z), 0.006, 0.016) * ramp(np.float32(abs(x)), 0.016, 0.009))
        if share <= 0:
            continue
        for g in vert.groups:
            g.weight *= 1 - share
        groups['jaw'].add([vert.index], share, 'REPLACE')


def export(rig, body):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    body.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_skins=True, export_animations=False, export_morph=False, export_tangents=False,
        export_image_format='JPEG', export_jpeg_quality=93, export_all_influences=False, export_attributes=True,
    )
    triangles = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print(f'{OUT}: {os.path.getsize(OUT) / 1e6:.2f} MB, {triangles} triangoli, {len(body.data.vertices)} vertici')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = build_body()
    grey = bpy.data.materials.new('grigio')
    grey.diffuse_color = (0.16, 0.15, 0.16, 1)
    grey.roughness = 0.7
    body.data.materials.append(grey)
    eyes = build_eyes()
    amber = bpy.data.materials.new('ambra')
    amber.diffuse_color = (0.85, 0.55, 0.12, 1)
    eyes.data.materials.append(amber)
    if PREVIEW:
        render_views(PREVIEW, 'forma')
        render_views(PREVIEW, 'sagoma', names=('fianco', 'fronte', 'tre quarti', 'retro', 'alto', 'testa'), size=(400, 300), flat=True)
    if SHAPE_ONLY:
        return
    image = build_coat(body)
    if PREVIEW:
        image.filepath_raw = os.path.join(PREVIEW, 'manto.png')
        image.save()
        image.pack()
        render_views(PREVIEW, 'dipinta', names=('fianco', 'tre quarti', 'retro', 'testa'), textured=True)
    rig = build_rig(body, eyes)
    export(rig, body)


main()
