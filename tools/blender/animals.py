# Gli animali del paese: cane della cascina, gallina, piccione, airone, corvo, riccio, lucertola; e il manto del gatto rosso.
# Uso: blender -b -P tools/blender/animals.py -- [--solo cane,gallina] [--anteprima CARTELLA] [--manto]
# Ogni animale costruito resta in una cartella di lavoro (CACHE): con --solo si rifà solo quello e si riesporta tutto.
# Coordinate di lavoro come nel gioco: x sinistra dell'animale, y alto, z muso. Metri.
# Nel file: per ogni animale una pelle con scheletro (ossa «nome_osso») e una trama dipinta. La striscia destra
# della trama (u > 0,94) è riservata agli occhi: lì il materiale aggiunge il riflesso.
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models', 'animals.glb')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = ARGS[ARGS.index('--anteprima') + 1] if '--anteprima' in ARGS else None
ONLY = ARGS[ARGS.index('--solo') + 1].split(',') if '--solo' in ARGS else None
CACHE = os.environ.get('CACHE_ANIMALI', '/tmp/claude-1000/s/855065061517/scratchpad/animali/cache')
STRIP = 0.94  # le UV della pelle stanno a sinistra di qui
PI = math.pi


def blender(p):
    """Dal sistema del gioco a quello di Blender (z alto, muso verso -y)."""
    return Vector((p[0], -p[2], p[1]))


# ───────────────────────── volume ─────────────────────────

class Field:
    """Distanza con segno su mezza griglia (x ≥ 0): a riposo un animale è simmetrico."""

    def __init__(self, lo, hi, cell):
        self.cell, self.pad = cell, cell * 16
        self.x = np.arange(0, hi[0] + cell, cell, dtype=np.float32)
        self.y = np.arange(lo[1], hi[1] + cell, cell, dtype=np.float32)
        self.z = np.arange(lo[2], hi[2] + cell, cell, dtype=np.float32)
        self.d = np.full((len(self.x), len(self.y), len(self.z)), 1.0, dtype=np.float32)

    def _box(self, lo, hi):
        cut = []
        for axis, a, b in zip((self.x, self.y, self.z), lo, hi):
            i = max(0, int(np.searchsorted(axis, a - self.pad)))
            j = min(len(axis), int(np.searchsorted(axis, b + self.pad)) + 1)
            cut.append(slice(i, max(i, j)))
        s = tuple(cut)
        return s, (self.x[s[0]][:, None, None], self.y[s[1]][None, :, None], self.z[s[2]][None, None, :])

    def add(self, shape, k=None):
        """Fonde una forma: k è la larghezza del raccordo."""
        k = k or self.cell * 3
        s, p = self._box(*shape.bounds)
        if 0 in self.d[s].shape:
            return
        a, b = self.d[s], shape(p)
        h = np.maximum(k - np.abs(a - b), 0) / k
        self.d[s] = np.minimum(a, b) - h * h * k * 0.25

    def cut(self, shape, k=None):
        """Scava una forma."""
        k = k or self.cell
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
    return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * slope[i]
            + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * slope[i + 1])


class Loft:
    """Tronco per sezioni (z, dorso, ventre, mezza larghezza). `egg` stringe la sezione verso l'alto (o il basso, se negativo)."""

    def __init__(self, stations, egg=0.0, power=2.0):
        s = np.array(stations, dtype=np.float64)
        self.s, self.egg, self.power = s, egg, power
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
        z0, z1 = self.s[0, 0], self.s[-1, 0]
        beyond = np.maximum(np.maximum(z0 - z, z - z1), 0)
        return np.where(beyond > 0, np.sqrt(np.maximum(d, 0) ** 2 + beyond ** 2), d).astype(np.float32)


def surface(d, xs, ys, zs, cell):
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
        point[..., axis] += t * cell
        point *= crossing[..., None]
        for du in (0, 1):
            for dv in (0, 1):
                src = [slice(None)] * 3
                src[u] = slice(du, d.shape[u] - 1 + du)
                src[v] = slice(dv, d.shape[v] - 1 + dv)
                total += point[tuple(src)]
                count += crossing[tuple(src)]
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


# ───────────────────────── pittura ─────────────────────────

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


def srgb(hex_colour):
    h = hex_colour.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def near(p, c, r0, r1):
    """1 entro r0 dal punto c, 0 oltre r1."""
    return ramp(np.linalg.norm(p - np.array(c, dtype=np.float32), axis=1), r1, r0)


def blob(p, c, r):
    """1 al centro di un ellissoide, 0 al bordo (sfumato)."""
    q = (p - np.array(c, dtype=np.float32)) / np.array(r, dtype=np.float32)
    return ramp(np.linalg.norm(q, axis=1), 1.0, 0.72)


def mixin(colour, to, amount):
    colour += (to - colour) * np.clip(amount, 0, 1)[:, None]


def hairs(p, flow, scale, seed, stretch=5.0):
    """Rumore stirato lungo una direzione: pennellate che seguono pelo o penne."""
    flow = flow / np.maximum(np.linalg.norm(flow, axis=1, keepdims=True), 1e-6)
    along = (p * flow).sum(axis=1, keepdims=True)
    across = p - flow * along
    return clouds(across + flow * along / stretch, scale, seed, 2)


def texel_map(mesh, side, parts):
    """Per ogni punto della trama: posizione, normale e pezzo a cui appartiene (0 la pelle)."""
    pos = np.zeros((side, side, 3), dtype=np.float32)
    nor = np.zeros((side, side, 3), dtype=np.float32)
    part = np.zeros((side, side), dtype=np.int16)
    hit = np.zeros((side, side), dtype=bool)
    uv = mesh.uv_layers.active.data
    co = np.array([(q.co.x, q.co.z, -q.co.y) for q in mesh.vertices], dtype=np.float32)
    no = np.array([(q.normal.x, q.normal.z, -q.normal.y) for q in mesh.vertices], dtype=np.float32)
    mesh.calc_loop_triangles()
    for tri in mesh.loop_triangles:
        t = np.array([uv[i].uv[:] for i in tri.loops], dtype=np.float64) * side - 0.5
        ids = list(tri.vertices)
        p, n = co[ids], no[ids]
        x0, y0 = np.floor(t.min(axis=0) - 1).astype(int).clip(0, side - 1)
        x1, y1 = np.ceil(t.max(axis=0) + 1).astype(int).clip(0, side - 1)
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        e1, e2 = t[1] - t[0], t[2] - t[0]
        area = e1[0] * e2[1] - e1[1] * e2[0]
        if abs(area) < 1e-9:
            continue
        dx, dy = gx - t[0, 0], gy - t[0, 1]
        b = (dx * e2[1] - dy * e2[0]) / area
        c = (dy * e1[0] - dx * e1[1]) / area
        a = 1 - b - c
        inside = (a > -0.6) & (b > -0.6) & (c > -0.6)  # un po' oltre il bordo: copre le cuciture
        exact = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6)
        keep = inside & (exact | ~hit[gy, gx])
        w = np.stack([a, b, c], axis=-1)[keep].astype(np.float32)
        pos[gy[keep], gx[keep]] = w @ p
        nor[gy[keep], gx[keep]] = w @ n
        part[gy[keep], gx[keep]] = parts[ids[0]]
        hit[gy[keep], gx[keep]] = True
    return pos, nor, part, hit


# ───────────────────────── pezzi fatti a mano ─────────────────────────

def tube(points, radii, n=5, cap=True):
    """Tubo lungo una spezzata, con un raggio per punto."""
    pts = [np.array(p, dtype=np.float64) for p in points]
    verts, faces = [], []
    for i, p in enumerate(pts):
        d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
        d /= np.linalg.norm(d)
        s = np.cross(d, (1, 0, 0.001))
        s /= np.linalg.norm(s)
        u = np.cross(s, d)
        for j in range(n):
            a = 2 * PI * j / n
            verts.append(p + (s * math.cos(a) + u * math.sin(a)) * radii[i])
    for i in range(len(pts) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    if cap:
        faces.append(tuple(range(n - 1, -1, -1)))
        faces.append(tuple(range((len(pts) - 1) * n, len(pts) * n)))
    return verts, faces


def sheet(rows):
    """Superficie aperta da una griglia di punti: rows[i][j]."""
    n, m = len(rows), len(rows[0])
    verts = [np.array(p, dtype=np.float64) for r in rows for p in r]
    faces = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n - 1) for j in range(m - 1)]
    return verts, faces


def mirrored(verts, faces):
    return [np.array(v) * (-1, 1, 1) for v in verts], [tuple(reversed(f)) for f in faces]


# ───────────────────────── un animale ─────────────────────────

def new_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([blender(p) for p in verts], [], [tuple(int(i) for i in q) for q in faces])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


class Animal:
    def __init__(self, name, lo, hi, cell, triangles, side=512):
        self.name, self.triangles, self.side = name, triangles, side
        self.f = Field(lo, hi, cell)
        self.bones, self.parts, self.eyes, self.tags = [], [], [], ['pelle']
        self.smooth = 3
        self.variants = 1  # trame affiancate: stessa pelle, colori diversi
        self.eye_mesh = (3, 8)

    def bone(self, name, a, b, parent=None, auto=True):
        """Perno, punta, genitore. `auto`: la pelle la pesa Blender; altrimenti l'osso muove solo i pezzi che lo nominano."""
        self.bones.append((name, tuple(a), tuple(b), parent, auto))

    def chain(self, names, points, parent=None, auto=True):
        for i, name in enumerate(names):
            self.bone(name, points[i], points[i + 1], names[i - 1] if i else parent, auto)

    def tag(self, name):
        if name not in self.tags:
            self.tags.append(name)
        return self.tags.index(name)

    def part(self, geo, weights, both=False, flat=False, tag='pezzo'):
        """Un pezzo fatto a mano. weights: nome d'osso, oppure funzione (punto) → {osso: peso}. `both`: anche lo specchiato (L → R)."""
        verts, faces = geo
        tag = self.tag(tag)
        self.parts.append((verts, faces, weights, flat, tag))
        if both:
            v2, f2 = mirrored(verts, faces)
            swap = (lambda n: n[:-1] + 'R' if n.endswith('L') else n)
            w2 = swap(weights) if isinstance(weights, str) else (lambda p, w=weights: {swap(k): x for k, x in w(np.array(p) * (-1, 1, 1)).items()})
            self.parts.append((v2, f2, w2, flat, tag))

    def eye(self, centre, radius, yaw, bone, pitch=0.0, spread=72):
        """Calotta dell'occhio sinistro (e la sua specchiata), con le UV sul disco riservato."""
        self.eyes.append((np.array(centre, dtype=np.float64), radius, yaw, pitch, bone, math.radians(spread)))

    # ── costruzione ──

    def skin(self):
        d, xs = self.f.full()
        verts, faces = surface(d, xs, self.f.y, self.f.z, self.f.cell)
        body = new_object(self.name, verts, faces)
        bm = bmesh.new()
        bm.from_mesh(body.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for _ in range(self.smooth):
            bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.to_mesh(body.data)
        bm.free()
        activate(body)
        fine = len(body.data.polygons) * 2
        if fine > self.triangles:
            mod = body.modifiers.new('decimate', 'DECIMATE')
            mod.ratio = self.triangles / fine
            mod.use_symmetry = True
            mod.symmetry_axis = 'X'
            bpy.ops.object.modifier_apply(modifier=mod.name)
        body.data.validate()
        for p in body.data.polygons:
            p.use_smooth = True
        return body

    def rig(self, body):
        data = bpy.data.armatures.new(f'{self.name}_rig')
        rig = bpy.data.objects.new(f'{self.name}_rig', data)
        bpy.context.scene.collection.objects.link(rig)
        activate(rig)
        bpy.ops.object.mode_set(mode='EDIT')
        for name, a, b, parent, auto in self.bones:
            bone = data.edit_bones.new(f'{self.name}_{name}')
            bone.head, bone.tail = blender(a), blender(b)
            if parent:
                bone.parent = data.edit_bones[f'{self.name}_{parent}']
        bpy.ops.object.mode_set(mode='OBJECT')
        for name, a, b, parent, auto in self.bones:
            data.bones[f'{self.name}_{name}'].use_deform = auto
        bpy.ops.object.select_all(action='DESELECT')
        body.select_set(True)
        rig.select_set(True)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
        bare = sum(1 for vert in body.data.vertices if not vert.groups)
        if bare:
            # Sui modelli piccoli il calcolo di Blender non converge: pesi dalla distanza dalle ossa, poi levigati
            print(f'{self.name}: pesi dalla distanza ({bare} vertici senza pesi dal calore)')
            p = np.array([(q.co.x, q.co.z, -q.co.y) for q in body.data.vertices])
            auto = [(name, np.array(a), np.array(b)) for name, a, b, parent, on in self.bones if on]
            w = np.zeros((len(p), len(auto)))
            for i, (name, a, b) in enumerate(auto):
                t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
                w[:, i] = 1 / (np.linalg.norm(p - a - t[:, None] * (b - a), axis=1) + self.f.cell * 2) ** 4
            w /= w.sum(axis=1, keepdims=True)
            w = self.smooth_weights(body, w, np.ones(len(p), dtype=bool), 4)
            for i, (name, a, b) in enumerate(auto):
                group = body.vertex_groups.get(f'{self.name}_{name}') or body.vertex_groups.new(name=f'{self.name}_{name}')
                for index in np.nonzero(w[:, i] > 0.004)[0]:
                    group.add([int(index)], float(w[index, i]), 'REPLACE')
        for bone in data.bones:
            bone.use_deform = True
            if bone.name not in body.vertex_groups:
                body.vertex_groups.new(name=bone.name)
        return rig

    def weights(self, body):
        """Matrice dei pesi (vertici × ossa) e nomi, per ritoccarli."""
        names = [g.name[len(self.name) + 1:] for g in body.vertex_groups]
        w = np.zeros((len(body.data.vertices), len(names)), dtype=np.float64)
        for vert in body.data.vertices:
            for g in vert.groups:
                w[vert.index, g.group] = g.weight
        p = np.array([(q.co.x, q.co.z, -q.co.y) for q in body.data.vertices])
        self.given = w.copy()
        return w, {n: i for i, n in enumerate(names)}, p

    def set_weights(self, body, w):
        lost = w.sum(axis=1) < 0.05  # a chi i ritocchi hanno tolto tutto tornano i pesi di partenza
        w[lost] = self.given[lost]
        w = w / np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
        for i, group in enumerate(body.vertex_groups):
            group.remove(range(len(w)))
            for index in np.nonzero(w[:, i] > 0.004)[0]:
                group.add([int(index)], float(w[index, i]), 'REPLACE')

    def smooth_weights(self, body, w, where, passes=3):
        edges = np.array([e.vertices[:] for e in body.data.edges])
        for _ in range(passes):
            total, count = np.zeros_like(w), np.zeros(len(w))
            for a, b in ((0, 1), (1, 0)):
                np.add.at(total, edges[:, a], w[edges[:, b]])
                np.add.at(count, edges[:, a], 1)
            w[where] = (w[where] + total[where] / np.maximum(count[where], 1)[:, None]) / 2
        return w

    def refine(self, body):
        """Ritocco dei pesi, per chi ne ha bisogno."""

    def paint(self, p, n, part, variant=0):
        raise NotImplementedError

    def paint_eye(self, r, a):
        """Colore dell'occhio sul disco: r da 0 (centro) a 1 (bordo). Scuro, quasi senza iride."""
        return srgb('#0b0908') + (srgb('#2a1c12') - srgb('#0b0908')) * (ramp(r, 0.35, 0.6) * ramp(r, 0.95, 0.7))[:, None]

    def join(self, body, extra):
        bpy.ops.object.select_all(action='DESELECT')
        extra.select_set(True)
        body.select_set(True)
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.join()

    def build(self):
        body = self.skin()
        rig = self.rig(body)
        self.refine(body)
        parts = [0] * len(body.data.vertices)
        for verts, faces, weights, flat, tag in self.parts:
            piece = new_object('pezzo', verts, faces)
            if flat:
                for poly in piece.data.polygons:
                    poly.use_smooth = False
            for i, v in enumerate(verts):
                for bone, w in ({weights: 1.0} if isinstance(weights, str) else weights(v)).items():
                    if w > 0.003:
                        name = f'{self.name}_{bone}'
                        (piece.vertex_groups.get(name) or piece.vertex_groups.new(name=name)).add([i], w, 'REPLACE')
            parts += [tag] * len(verts)
            self.join(body, piece)
        activate(body)
        bpy.ops.object.vertex_group_limit_total(limit=4)
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        # UV: tutto a sinistra della striscia degli occhi
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.006, area_weight=0.0)
        bpy.ops.object.mode_set(mode='OBJECT')
        mesh = body.data
        for loop in mesh.uv_layers.active.data:
            loop.uv.x *= STRIP - 0.004
        side = self.side
        pos, nor, part, hit = texel_map(mesh, side, parts)
        flat_n = nor.reshape(-1, 3) / np.maximum(np.linalg.norm(nor.reshape(-1, 3), axis=1, keepdims=True), 1e-6)
        r0 = (1 - STRIP) / 2 - 0.004
        cu, cv = STRIP + (1 - STRIP) / 2, (1 - STRIP) / 2
        gy, gx = np.mgrid[0:side, 0:side]
        ex, ey = ((gx + 0.5) / side - cu) / r0, ((gy + 0.5) / side - cv) / r0
        zone = (gx / side > STRIP - 0.002) & (gy / side < (1 - STRIP) + 0.004)
        columns = []
        for variant in range(self.variants):
            rgb = np.clip(self.paint(pos.reshape(-1, 3), flat_n, part.reshape(-1), variant), 0, 1).reshape(side, side, 3)
            rgb[~hit] = rgb[hit].mean(axis=0)
            # Occhio: un disco in basso a destra
            rgb[zone] = self.paint_eye(np.hypot(ex, ey)[zone], np.stack([ex[zone], ey[zone]], axis=1))
            columns.append(rgb)
        rgb = np.concatenate(columns, axis=1)
        wide = side * self.variants
        image = bpy.data.images.new(f'{self.name}_manto', wide, side, alpha=False)
        rgba = np.concatenate([rgb, np.ones((side, wide, 1), dtype=np.float32)], axis=-1)
        image.pixels.foreach_set(rgba.reshape(-1).astype(np.float32))
        image.file_format = 'PNG'
        image.pack()
        coat = bpy.data.materials.new(f'{self.name}_manto')
        coat.use_nodes = True
        shader = coat.node_tree.nodes['Principled BSDF']
        node = coat.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        coat.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
        shader.inputs['Roughness'].default_value = 0.85
        mesh.materials.append(coat)
        if self.eyes:
            caps = self.eye_caps(cu, cv, r0)
            caps.data.materials.append(coat)
            self.join(body, caps)
        triangles = sum(len(p.vertices) - 2 for p in body.data.polygons)
        print(f'{self.name}: {triangles} triangoli, {len(body.data.vertices)} vertici, {len(self.bones)} ossa')
        if PREVIEW:
            image.filepath_raw = os.path.join(PREVIEW, f'{self.name}_manto.png')
            os.makedirs(PREVIEW, exist_ok=True)
            image.save()
            image.pack()
            render_views(PREVIEW, self.name, body)
        return rig, body

    def eye_caps(self, cu, cv, r0):
        rings, around = self.eye_mesh
        verts, faces, uvs, groups = [], [], [], []
        for centre, radius, yaw, pitch, bone, spread in self.eyes:
            for side in (1, -1):
                turn = rot_y(yaw * side) @ rot_x(-pitch)
                c = centre * (side, 1, 1)
                first = len(verts)
                verts.append(c + turn @ np.array([0, 0, radius]))
                uvs.append((cu, cv))
                for i in range(1, rings + 1):
                    a = spread * i / rings
                    for j in range(around):
                        b = 2 * PI * j / around
                        verts.append(c + turn @ (radius * np.array([math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a)])))
                        uvs.append((cu + r0 * i / rings * math.cos(b) * side, cv + r0 * i / rings * math.sin(b)))
                for j in range(around):
                    faces.append((first, first + 1 + j, first + 1 + (j + 1) % around))
                for i in range(rings - 1):
                    for j in range(around):
                        a, b = first + 1 + i * around + j, first + 1 + i * around + (j + 1) % around
                        faces.append((a, a + around, b + around, b))
                groups += [bone] * (len(verts) - first)
        eyes = new_object('occhi', verts, faces)
        layer = eyes.data.uv_layers.new(name='UVMap')
        for loop in eyes.data.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
        for i, bone in enumerate(groups):
            name = f'{self.name}_{bone}'
            (eyes.vertex_groups.get(name) or eyes.vertex_groups.new(name=name)).add([i], 1.0, 'REPLACE')
        return eyes


# ───────────────────────── anteprime ─────────────────────────

def render_views(folder, tag, body, size=(520, 400)):
    """Fianco, fronte, tre quarti, retro, alto, testa: in un solo foglio."""
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.image_settings.file_format = 'PNG'
    shading = scene.display.shading
    shading.light = 'STUDIO'
    shading.color_type = 'TEXTURE'
    shading.show_cavity = True
    shading.cavity_type = 'BOTH'
    shading.show_shadows = False
    scene.view_settings.view_transform = 'Standard'
    scene.world = scene.world or bpy.data.worlds.new('w')
    scene.world.color = (0.55, 0.6, 0.6)
    co = np.array([(q.co.x, q.co.z, -q.co.y) for q in body.data.vertices])
    lo, hi = co.min(axis=0), co.max(axis=0)
    mid, span = (lo + hi) / 2, float((hi - lo).max())
    front = np.array([0, hi[1] - (hi[1] - lo[1]) * 0.2, hi[2] - (hi[2] - lo[2]) * 0.12])
    views = [((1, 0.1, 0), mid, span * 1.15), ((0, 0.1, 1), mid, span * 0.9), ((0.62, 0.3, 0.75), mid, span * 1.15),
             ((-0.5, 0.25, -0.85), mid, span * 1.15), ((0.001, 1, 0), mid, span * 1.15), ((0.6, 0.15, 0.8), front, span * 0.42)]
    tiles = []
    for i, (eye, target, width) in enumerate(views):
        data = bpy.data.cameras.new('cam')
        data.type = 'ORTHO'
        data.ortho_scale = width
        data.clip_start, data.clip_end = 0.01, 50
        cam = bpy.data.objects.new('cam', data)
        scene.collection.objects.link(cam)
        t = blender(target)
        e = t + blender(eye).normalized() * 5
        cam.location = e
        cam.rotation_euler = (t - e).to_track_quat('-Z', 'Y').to_euler()
        scene.camera = cam
        path = os.path.join(folder, f'_{tag}_{i}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        tiles.append(np.array(img.pixels[:], dtype=np.float32).reshape(size[1], size[0], 4))
        bpy.data.images.remove(img)
        os.remove(path)
        bpy.data.objects.remove(cam)
    out_sheet = np.ones((2 * size[1], 3 * size[0], 4), dtype=np.float32)
    for i, t in enumerate(tiles):
        r, c = 1 - i // 3, i % 3
        out_sheet[r * size[1]:(r + 1) * size[1], c * size[0]:(c + 1) * size[0]] = t
    out = bpy.data.images.new('sheet', out_sheet.shape[1], out_sheet.shape[0])
    out.pixels.foreach_set(out_sheet.reshape(-1))
    out.filepath_raw = os.path.join(folder, f'{tag}.png')
    out.file_format = 'PNG'
    out.save()
    bpy.data.images.remove(out)


# ───────────────────────── il vecchio cane ─────────────────────────
# Un bracco bianco e arancio, grande e un po' appesantito: garrese a 62 cm, orecchie lunghe, labbra pendenti, muso ingrigito.

D = {
    'hips': (0, 0.555, -0.30), 'rump': (0, 0.53, -0.41), 'spine': (0, 0.555, -0.13), 'chest': (0, 0.555, 0.06),
    'neck1': (0, 0.585, 0.25), 'neck2': (0, 0.665, 0.335), 'head': (0, 0.735, 0.405), 'crown': (0, 0.72, 0.52),
    'jaw': (0, 0.692, 0.445), 'chin': (0, 0.632, 0.625), 'nose': (0, 0.685, 0.672),
    'ear': (0.066, 0.768, 0.418), 'earmid': (0.086, 0.690, 0.430), 'eartip': (0.088, 0.600, 0.450),
    'eye': (0.0365, 0.762, 0.497),
    'shoulder': (0.095, 0.455, 0.225), 'elbow': (0.100, 0.335, 0.140), 'wrist': (0.100, 0.125, 0.160),
    'knuckle': (0.100, 0.035, 0.170), 'claw': (0.100, 0.012, 0.235),
    'hip': (0.080, 0.515, -0.325), 'knee': (0.098, 0.345, -0.215), 'hock': (0.098, 0.175, -0.395),
    'ball': (0.098, 0.035, -0.365), 'toe': (0.098, 0.012, -0.295),
    'tail': (0, 0.545, -0.405),
}
DOG_TAIL = np.array([0, -0.93, -0.37]) / math.hypot(0.93, 0.37)
DOG_TAIL_LENGTH, DOG_TAIL_BONES = 0.31, 4


def dv(name, dx=0.0, dy=0.0, dz=0.0):
    p = D[name]
    return (p[0] + dx, p[1] + dy, p[2] + dz)


class Dog(Animal):
    def __init__(self):
        super().__init__('dog', (0, -0.012, -0.72), (0.19, 0.84, 0.72), 0.004, 8300, side=1024)
        f = self.f
        # Tronco: torace profondo fino al gomito, ventre appena rientrato, dorso che cede un poco dietro al garrese
        f.add(Loft([
            (-0.425, 0.535, 0.455, 0.030),
            (-0.375, 0.588, 0.385, 0.080),
            (-0.290, 0.606, 0.352, 0.097),
            (-0.180, 0.598, 0.345, 0.100),
            (-0.060, 0.592, 0.312, 0.110),
            (0.050, 0.598, 0.270, 0.118),
            (0.150, 0.616, 0.256, 0.118),
            (0.235, 0.628, 0.280, 0.102),
            (0.300, 0.602, 0.340, 0.070),
            (0.335, 0.570, 0.410, 0.030),
        ], egg=-0.14, power=2.3), k=0.012)
        # Punta dell'anca e garrese
        f.add(Ellipsoid((0.058, 0.582, -0.285), (0.030, 0.030, 0.050)), k=0.03)
        f.add(Ellipsoid((0, 0.618, 0.205), (0.040, 0.030, 0.070)), k=0.04)
        # Petto e sterno
        f.add(Ellipsoid((0, 0.43, 0.285), (0.075, 0.095, 0.060)), k=0.04)
        # Collo forte, con la giogaia
        f.add(Cone((0, 0.515, 0.235), (0, 0.715, 0.405), 0.098, 0.066, flat=(0.80, 1, 1)), k=0.05)
        f.add(Ellipsoid((0, 0.60, 0.385), (0.036, 0.075, 0.045), rot_x(-0.6)), k=0.04)
        # Scapola e spalla
        f.add(Ellipsoid((0.085, 0.50, 0.185), (0.040, 0.125, 0.075), rot_x(-0.45)), k=0.05)
        f.add(Cone(D['shoulder'], D['elbow'], 0.052, 0.043), k=0.04)
        f.add(Cone(D['elbow'], D['wrist'], 0.031, 0.021, flat=(0.85, 1, 1)), k=0.03)
        f.add(Ellipsoid(dv('elbow', 0, -0.055, -0.004), (0.024, 0.075, 0.037)), k=0.02)
        f.add(Ellipsoid(dv('elbow', 0, 0.005, -0.03), (0.022, 0.035, 0.028)), k=0.02)
        f.add(Ellipsoid(dv('wrist', 0, 0.0, -0.006), (0.022, 0.028, 0.026)), k=0.012)
        f.add(Cone(D['wrist'], D['knuckle'], 0.022, 0.024), k=0.012)
        f.add(Ellipsoid(dv('knuckle', 0, 0.002, 0.024), (0.031, 0.030, 0.040)), k=0.012)
        f.add(Ellipsoid(dv('knuckle', 0, -0.014, 0.050), (0.030, 0.018, 0.024)), k=0.008)
        # Coscia larga, gamba, garretto, piede
        f.add(Ellipsoid(dv('hip', 0.004, -0.085, 0.045), (0.050, 0.145, 0.095), rot_x(-0.52)), k=0.06)
        f.add(Cone(D['knee'], D['hock'], 0.042, 0.019, flat=(0.8, 1, 1)), k=0.035)
        f.add(Ellipsoid(dv('hock', 0, 0.008, -0.006), (0.019, 0.030, 0.026)), k=0.012)
        f.add(Ellipsoid(dv('knee', 0, -0.05, -0.085), (0.024, 0.07, 0.036), rot_x(0.8)), k=0.025)
        f.add(Cone(D['hock'], D['ball'], 0.019, 0.023), k=0.012)
        f.add(Ellipsoid(dv('ball', 0, 0.002, 0.022), (0.029, 0.029, 0.038)), k=0.012)
        f.add(Ellipsoid(dv('ball', 0, -0.014, 0.048), (0.028, 0.018, 0.024)), k=0.008)
        # Coda grossa alla base
        a = np.array(D['tail'])
        f.add(Cone(a - DOG_TAIL * 0.03, a + DOG_TAIL * 0.12, 0.036, 0.027), k=0.04)
        f.add(Cone(a + DOG_TAIL * 0.12, a + DOG_TAIL * (DOG_TAIL_LENGTH - 0.016), 0.027, 0.015), k=0.01)
        self.head()

    def head(self):
        f = self.f
        # Cranio lungo, con l'occipite che sporge; muso squadrato e profondo, appena montonino
        f.add(Ellipsoid((0, 0.752, 0.445), (0.068, 0.062, 0.080), rot_x(0.25)), k=0.03)
        f.add(Ellipsoid((0, 0.792, 0.392), (0.030, 0.022, 0.035)), k=0.03)
        f.add(Cone((0, 0.738, 0.500), (0, 0.722, 0.628), 0.046, 0.040, flat=(0.92, 1, 1)), k=0.03)
        f.add(Ellipsoid((0, 0.708, 0.628), (0.037, 0.040, 0.030)), k=0.016)
        f.add(Ellipsoid((0, 0.733, 0.657), (0.025, 0.020, 0.015)), k=0.010)  # tartufo
        # Mandibola, quasi tutta nascosta dalle labbra
        f.add(Cone((0, 0.690, 0.470), (0, 0.664, 0.612), 0.036, 0.026, flat=(1, 0.8, 1)), k=0.02)
        # Labbra pendenti: una tenda lungo tutto il muso, più bassa verso l'angolo della bocca
        f.add(Ellipsoid((0.030, 0.676, 0.575), (0.021, 0.050, 0.078), rot_x(0.16)), k=0.022)
        # Guancia e arcata
        f.add(Ellipsoid((0.043, 0.722, 0.455), (0.026, 0.038, 0.045)), k=0.03)
        f.add(Ellipsoid(dv('eye', -0.004, 0.019, -0.004), (0.024, 0.011, 0.022), rot_z(0.25)), k=0.02)
        # Orecchie lunghe e basse, piatte, appena accartocciate
        f.add(Cone(dv('ear', 0.002, -0.01, 0), dv('earmid', 0, 0, 0.005), 0.046, 0.058, flat=(0.24, 1, 1), turn=rot_y(-0.25)), k=0.016)
        f.add(Cone(dv('earmid', 0, 0, 0.005), dv('eartip', 0, 0.02, 0.0), 0.058, 0.040, flat=(0.22, 1, 1), turn=rot_y(-0.25)), k=0.012)
        # Occhio infossato, con la palpebra inferiore che cede
        f.cut(Ellipsoid(dv('eye', 0.003, -0.002, 0.008), (0.0125, 0.0095, 0.011), rot_y(0.5) @ rot_z(-0.2)), k=0.004)
        # Narici e taglio della bocca
        f.cut(Ellipsoid((0.011, 0.731, 0.672), (0.005, 0.004, 0.007), rot_z(0.5)), k=0.003)
        self.eye(dv('eye', -0.0025, 0, -0.003), 0.0125, 0.5, 'head', spread=80)
        # Scheletro
        self.bone('hips', D['hips'], D['rump'])
        self.chain(['spine', 'chest', 'neck1', 'neck2', 'head'], [D[k] for k in ('hips', 'spine', 'chest', 'neck1', 'neck2', 'head')] + [D['crown']], 'hips')
        self.bones[1] = ('spine', D['hips'], D['spine'], 'hips', True)
        self.bones[2] = ('chest', D['spine'], D['neck1'], 'spine', True)
        self.bones[3] = ('neck1', D['neck1'], D['neck2'], 'chest', True)
        self.bones[4] = ('neck2', D['neck2'], D['head'], 'neck1', True)
        self.bones[5] = ('head', D['head'], D['crown'], 'neck2', True)
        self.bone('jaw', D['jaw'], D['chin'], 'head')
        self.bone('ribs', (0, 0.44, 0.06), (0, 0.50, 0.06), 'chest', auto=False)  # si gonfia col respiro
        a, step = np.array(D['tail']), DOG_TAIL_LENGTH / DOG_TAIL_BONES
        self.chain([f'tail{i + 1}' for i in range(DOG_TAIL_BONES)], [a + DOG_TAIL * step * i for i in range(DOG_TAIL_BONES + 1)], 'hips')
        for side, s in (('L', 1), ('R', -1)):
            m = lambda name: (D[name][0] * s, D[name][1], D[name][2])
            self.chain([f'ear{side}', f'eartip{side}'], [m('ear'), m('earmid'), m('eartip')], 'head')
            self.chain([f'arm{side}', f'forearm{side}', f'hand{side}', f'fingers{side}'], [m(k) for k in ('shoulder', 'elbow', 'wrist', 'knuckle', 'claw')], 'chest')
            self.chain([f'thigh{side}', f'shin{side}', f'foot{side}', f'toes{side}'], [m(k) for k in ('hip', 'knee', 'hock', 'ball', 'toe')], 'hips')

    def refine(self, body):
        w, col, p = self.weights(body)
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        # Le ossa delle zampe tengono la pelle entro un raggio dal proprio asse: ventre, petto e fianco restano alla colonna
        reach = {'arm': ('shoulder', 'elbow', 0.05, 0.10), 'forearm': ('elbow', 'wrist', 0.04, 0.08),
                 'thigh': ('hip', 'knee', 0.08, 0.14), 'shin': ('knee', 'hock', 0.045, 0.09)}
        above = {'arm': 1 - ramp(y, D['shoulder'][1] + 0.02, D['shoulder'][1] + 0.08), 'thigh': 1 - ramp(y, D['hip'][1], D['hip'][1] + 0.06)}
        for side, s in (('L', 1), ('R', -1)):
            same = ramp(x * s, -0.012, 0.012)
            for name, (start, end, close, far) in reach.items():
                a, b = (np.array(D[k]) * (s, 1, 1) for k in (start, end))
                along = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
                away = np.linalg.norm(p - a - along[:, None] * (b - a), axis=1)
                w[:, col[name + side]] *= ramp(away, far, close) * same * above.get(name, 1)
            # Le orecchie non tirano la guancia
            ear = ramp(x * s, 0.058, 0.074) * ramp(y, D['ear'][1] + 0.012, D['ear'][1] - 0.012)
            for name in ('ear' + side, 'eartip' + side):
                w[:, col[name]] *= ear
        spine = np.select([z > D['chest'][2], z > D['spine'][2]], [col['chest'], col['spine']], col['hips'])
        trunk = (z < D['neck1'][2] + 0.02) & (z > D['tail'][2] + 0.02)
        w[np.arange(len(w)), spine] += np.maximum(1 - w.sum(axis=1), 0) * ramp(y, 0.16, 0.22) * trunk
        w = self.smooth_weights(body, w, (y > 0.2) & trunk)
        # La testa è rigida: cranio e muso seguono solo la testa, la mandibola, le orecchie
        solid = ramp(z + (y - D['head'][1]) * 0.5, D['head'][2] + 0.01, D['head'][2] + 0.06)
        for name, i in col.items():
            if name not in ('head', 'jaw') and not name.startswith('ear'):
                w[:, i] *= 1 - solid
        lower = ramp(y, 0.705, 0.685) * ramp(z, 0.45, 0.50) * (1 - np.clip(w[:, col['earL']] + w[:, col['earR']] + w[:, col['eartipL']] + w[:, col['eartipR']], 0, 1))
        w[:, col['jaw']] = solid * lower
        w[:, col['head']] = np.where(solid > 0, np.maximum(solid - w[:, col['jaw']] - sum(w[:, col[k + s]] for k in ('ear', 'eartip') for s in 'LR'), 0) + w[:, col['head']] * (1 - solid), w[:, col['head']])
        breath = blob(p, (0, 0.44, 0.04), (0.26, 0.27, 0.32)) * 0.7
        w *= (1 - breath)[:, None]
        w[:, col['ribs']] = breath
        self.set_weights(body, w)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax = np.abs(x)
        up = n[:, 1]
        white, cream, shade_c = srgb('#c9c1b0'), srgb('#b5a588'), srgb('#8d857f')
        orange, deep, pale = srgb('#a9703f'), srgb('#7d4a28'), srgb('#c79763')
        grey = srgb('#8f8b88')
        colour = np.tile(white, (len(p), 1))
        # Bianco a masse: caldo dove si sporca, più freddo sotto
        mixin(colour, cream, ramp(clouds(p, 0.22, 5, 2), 0.42, 0.75) * 0.7)
        # Pezze arancio: orecchie e lati della testa, una sella larga, la groppa, qualche macchia sul fianco
        head_side = ramp(z, D['head'][2] - 0.045, D['head'][2] + 0.005) * ramp(ax + (clouds(p, 0.05, 7, 2) - 0.5) * 0.02, 0.010 + 0.012 * ramp(z, 0.40, 0.56), 0.022 + 0.012 * ramp(z, 0.40, 0.56)) * ramp(z + (0.74 - y) * 0.5 + (clouds(p, 0.04, 8, 2) - 0.5) * 0.05, 0.66, 0.60)
        head_side = np.maximum(head_side, ramp(z, 0.36, 0.40) * ramp(ax, 0.052, 0.062) * ramp(y, 0.56, 0.60))  # orecchie
        wobble = (clouds(p, 0.09, 9, 2) - 0.5) * 0.09
        patch = np.maximum.reduce([
            blob(p + wobble[:, None], (0.07, 0.61, -0.02), (0.20, 0.17, 0.21)),
            blob(p + wobble[:, None], (-0.04, 0.60, -0.36), (0.13, 0.16, 0.13)),
            blob(p + wobble[:, None], (-0.13, 0.42, 0.10), (0.06, 0.10, 0.11)),
            blob(p + wobble[:, None], (0.12, 0.40, -0.26), (0.06, 0.09, 0.08)),
            blob(p + wobble[:, None], (-0.10, 0.52, 0.27), (0.07, 0.09, 0.07)),
        ])
        patch = ramp(patch, 0.25, 0.55)
        # Moschettature: poche, sulle zampe e sul fianco
        fleck = ramp(clouds(p, 0.035, 21, 2), 0.66, 0.72) * ramp(clouds(p, 0.3, 4, 1), 0.45, 0.65) * ramp(z, 0.36, 0.30) * 0.75
        tone = orange + (pale - orange) * ramp(clouds(p, 0.12, 13, 2), 0.45, 0.8)[:, None] + (deep - orange) * ramp(clouds(p, 0.10, 31, 2), 0.5, 0.2)[:, None] * 0.6
        amount = np.maximum.reduce([head_side, patch, fleck])
        colour += (tone - colour) * amount[:, None]
        # Pennellate lungo il pelo, corto: appena accennate
        flow = np.tile(np.array([0, -0.25, -1], dtype=np.float32), (len(p), 1))
        flow[y < 0.32] = (0, -1, -0.1)
        stroke = hairs(p, flow, 0.03, 41, 6)
        colour *= (1 + (ramp(stroke, 0.6, 0.8) - ramp(stroke, 0.4, 0.2)) * 0.10)[:, None]
        broad = hairs(p, flow, 0.09, 57, 3)
        colour *= (1 + (ramp(broad, 0.55, 0.8) - ramp(broad, 0.45, 0.2)) * 0.08)[:, None]
        # Ombra propria: sotto il ventre, tra le zampe, sotto le orecchie e la gola
        under = ramp(up, -0.15, -0.9) * ramp(y, 0.10, 0.25)
        colour *= (1 - 0.30 * under)[:, None]
        mixin(colour, shade_c * colour / white, ramp(up, 0.2, -0.6) * 0.35)
        # Il muso ingrigito dagli anni: attorno al naso, alle labbra, sopra gli occhi
        face = ramp(z + (0.74 - y) * 0.4 + (clouds(p, 0.025, 6, 2) - 0.5) * 0.08, 0.53, 0.60) * ramp(y, 0.60, 0.64)
        brow = near(np.stack([ax, y, z], axis=1), dv('eye', 0, 0.012, 0.0), 0.016, 0.04) * 0.65
        mixin(colour, grey * (0.9 + 0.16 * clouds(p, 0.03, 3, 2))[:, None], np.maximum(face, brow) * 0.85)
        # Tartufo bruno rosato, labbra scure, bordo dell'occhio, interno dell'orecchio, unghie
        mixin(colour, srgb('#6e4a3b'), near(p, (0, 0.733, 0.668), 0.019, 0.026))
        mixin(colour, srgb('#3a241c'), near(np.stack([ax, y, z], axis=1), (0.011, 0.731, 0.673), 0.004, 0.009))
        lip = ramp(up, -0.35, -0.8) * ramp(z, 0.50, 0.54) * ramp(y, 0.70, 0.67) * ramp(y, 0.60, 0.62)
        mixin(colour, srgb('#5a3a30'), lip * 0.75)
        eye = np.linalg.norm(np.stack([ax, y, z], axis=1) - np.array(D['eye'], dtype=np.float32), axis=1)
        mixin(colour, srgb('#3a261d'), ramp(eye, 0.021, 0.0125) * 0.9)
        mixin(colour, srgb('#b98a78'), ramp(n[:, 0] * -np.sign(x), 0.3, 0.8) * ramp(y, 0.75, 0.70) * ramp(ax, 0.05, 0.065) * ramp(z, 0.36, 0.40) * ramp(y, 0.58, 0.62) * 0.5)
        pad = ramp(y, 0.012, 0.004) * ramp(up, -0.3, -0.8)
        mixin(colour, srgb('#4b3a34'), pad)
        return colour

    def paint_eye(self, r, a):
        iris, rim, pupil = srgb('#7a4a22'), srgb('#2b1a10'), srgb('#0d0907')
        c = iris + (srgb('#a36a30') - iris) * ramp(a[:, 1], 0.2, -0.6)[:, None] * 0.5
        c = c + (rim - c) * ramp(r, 0.62, 0.92)[:, None]
        return c + (pupil - c) * ramp(r, 0.40, 0.30)[:, None]


# ───────────────────────── uccelli ─────────────────────────
# Ossa comuni: hips (il corpo), neck1…, head, tail, wingL1/wingL2 (ali aperte: da chiuse il gioco le rimpicciolisce
# fino a farle sparire, e sul fianco resta l'ala dipinta), shinL, tarsusL, footL.

def scales(p, flow, size, seed=0):
    """Bordo scuro delle penne: file sfalsate di archi lungo `flow`. 0 dentro la penna, 1 sul bordo."""
    flow = flow / np.maximum(np.linalg.norm(flow, axis=1, keepdims=True), 1e-6)
    side = np.cross(flow, np.array([0.3, 1, 0.2], dtype=np.float32))
    side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-6)
    a = (p * flow).sum(axis=1) / size + (clouds(p, size * 4, seed, 1) - 0.5) * 0.6
    b = (p * side).sum(axis=1) / (size * 0.8)
    row = np.floor(a)
    b = b + 0.5 * (row % 2)
    fr, fc = a - row, b - np.floor(b)
    return ramp(np.hypot(fc - 0.5, fr * 0.9), 0.36, 0.5)


class Bird(Animal):
    def __init__(self, name, lo, hi, cell, triangles, side=512):
        super().__init__(name, lo, hi, cell, triangles, side)
        self.eye_mesh = (2, 6)
        self.wing_at = None

    def sides(self):
        return (('L', 1), ('R', -1))

    def leg(self, knee, ankle, foot, r0, r1, r2, toe, hind, spread=0.5, n=5):
        """Gamba piumata, tarso nudo, tre dita avanti e una dietro. Il piede poggia a y = 0."""
        knee, ankle, foot = (np.array(q, dtype=np.float64) for q in (knee, ankle, foot))
        self.part(tube([knee, ankle], [r0, r1], n), 'shinL', both=True, tag='gamba')
        self.part(tube([ankle + (ankle - foot) * 0.08, foot + (0, r2 * 0.4, 0)], [r2 * 1.15, r2], 4), 'tarsusL', both=True, tag='zampa')
        for angle, long in ((-spread, toe * 0.85), (0, toe), (spread, toe * 0.85), (PI, hind)):
            d = np.array([math.sin(angle), 0, math.cos(angle)])
            pts = [foot + (0, r2 * 0.9, 0) - d * r2, foot + d * long * 0.5 + (0, r2 * 0.75, 0), foot + d * long + (0, r2 * 0.3, 0)]
            self.part(tube(pts, [r2 * 0.95, r2 * 0.8, r2 * 0.35], 3), 'footL', both=True, tag='zampa')
        for side, s in self.sides():
            m = lambda q: (q[0] * s, q[1], q[2])
            self.bone(f'shin{side}', m(knee), m(ankle), 'hips', auto=False)
            self.bone(f'tarsus{side}', m(ankle), m(foot), f'shin{side}', auto=False)
            self.bone(f'foot{side}', m(foot), m(foot + (0, 0, toe)), f'tarsus{side}', auto=False)

    def wing(self, shoulder, span, chord, sweep=0.25, tip=0.3, ns=6, nc=3, camber=0.07, split=0.42, fingers=0):
        """Ala aperta, verso +x: bordo d'attacco avanti, punta arretrata. `fingers`: remiganti separate in punta."""
        sx, sy, sz = shoulder
        self.wing_at = (np.array(shoulder, dtype=np.float32), span, chord)
        rows = []
        for i in range(ns + 1):
            s = i / ns
            c = chord * (1 - (1 - tip) * s ** 1.7) * (0.75 + 0.25 * min(1, s * 5))
            lead = chord * 0.3 - sweep * span * s ** 1.6
            rows.append([(sx + span * s, sy + camber * c * math.sin(PI * (j / nc) ** 0.8) * (1 - 0.4 * s) - 0.03 * span * s * s,
                          sz + lead - c * (j / nc)) for j in range(nc + 1)])
        weights = lambda q: (lambda w: {'wingL1': 1 - w, 'wingL2': w})(float(ramp(np.float64((q[0] - sx) / span), split - 0.1, split + 0.1)))
        self.part(sheet(rows), weights, both=True, tag='ala')
        for k in range(fingers):
            # Remiganti che si aprono a ventaglio oltre la punta
            t = k / max(fingers - 1, 1)
            a0 = np.array(rows[-1][0]) + (np.array(rows[-1][-1]) - np.array(rows[-1][0])) * (0.1 + 0.8 * t)
            d = np.array([math.cos(0.15 + t * 1.0), -0.05, -math.sin(0.15 + t * 1.0)])
            w = chord * 0.09
            b = np.array([d[2], 0, -d[0]]) * w
            long = span * (0.2 - 0.05 * t)
            self.part(sheet([[a0 - d * w - b, a0 - d * w + b], [a0 + d * long * 0.7 - b, a0 + d * long * 0.7 + b], [a0 + d * long - b * 0.2, a0 + d * long + b * 0.2]]),
                      'wingL2', both=True, tag='ala')
        for side, s in self.sides():
            self.bone(f'wing{side}1', (sx * s, sy, sz), ((sx + span * split) * s, sy, sz - sweep * span * split ** 1.6), 'hips', auto=False)
            self.bone(f'wing{side}2', ((sx + span * split) * s, sy, sz - sweep * span * split ** 1.6), ((sx + span) * s, sy, sz - sweep * span), f'wing{side}1', auto=False)

    def wing_uv(self, p):
        """Lungo l'apertura (0 spalla, 1 punta) e lungo la corda (0 attacco, 1 uscita), per dipingere le penne."""
        at, span, chord = self.wing_at
        s = np.clip((np.abs(p[:, 0]) - at[0]) / span, 0, 1.3)
        return s, np.clip((at[2] + chord * 0.3 - 0.25 * span * s ** 1.6 - p[:, 2]) / (chord * 0.9), 0, 1.2)

    def spine(self, neck, head, crown, tail0, tail1, centre):
        self.bone('hips', centre, (centre[0], centre[1], centre[2] - 0.04))
        names = [f'neck{i + 1}' for i in range(len(neck) - 1)]
        self.chain(names, list(neck), 'hips')
        self.bone('head', head, crown, names[-1])
        self.bone('tail', tail0, tail1, 'hips')

    def refine(self, body):
        """Coda e testa restano rigide; il collo non tira il petto."""
        w, col, p = self.weights(body)
        self.shape_weights(w, col, p)
        self.set_weights(body, w)

    def shape_weights(self, w, col, p):
        pass


# ── la gallina ──

class Hen(Bird):
    def __init__(self):
        super().__init__('hen', (0, -0.006, -0.26), (0.12, 0.44, 0.2), 0.0025, 1000, side=512)
        self.variants = 3
        f = self.f
        # Corpo pieno, petto avanti, groppa che sale verso la coda
        f.add(Ellipsoid((0, 0.205, 0.0), (0.082, 0.088, 0.125), rot_x(-0.25)), k=0.02)
        f.add(Ellipsoid((0, 0.200, 0.075), (0.066, 0.075, 0.060)), k=0.03)
        f.add(Ellipsoid((0, 0.170, -0.02), (0.070, 0.060, 0.090)), k=0.03)  # ventre e piumino
        f.add(Ellipsoid((0.066, 0.215, -0.01), (0.022, 0.050, 0.085), rot_x(-0.2)), k=0.012)  # ala chiusa
        # Coda dritta, a ventaglio stretto
        f.add(Cone((0, 0.240, -0.10), (0, 0.330, -0.165), 0.044, 0.026, flat=(0.22, 1, 1)), k=0.03)
        f.add(Cone((0, 0.245, -0.11), (0, 0.290, -0.200), 0.036, 0.016, flat=(0.22, 1, 1)), k=0.02)
        # Collo e testa
        f.add(Cone((0, 0.235, 0.075), (0, 0.345, 0.105), 0.046, 0.026), k=0.03)
        f.add(Ellipsoid((0, 0.365, 0.112), (0.024, 0.026, 0.030)), k=0.015)
        f.add(Cone((0, 0.360, 0.135), (0, 0.350, 0.166), 0.011, 0.003, flat=(1, 0.8, 1)), k=0.006)  # becco
        # Cresta e bargigli
        f.add(Ellipsoid((0, 0.398, 0.118), (0.005, 0.016, 0.030), rot_x(-0.15)), k=0.006)
        f.add(Ellipsoid((0, 0.403, 0.100), (0.005, 0.014, 0.012)), k=0.004)
        f.add(Ellipsoid((0.007, 0.332, 0.136), (0.005, 0.014, 0.008)), k=0.004)
        f.cut(Ellipsoid((0.0235, 0.369, 0.124), (0.004, 0.0045, 0.0045)), k=0.002)
        self.eye((0.0205, 0.369, 0.1235), 0.0055, 1.25, 'head')
        self.spine([(0, 0.24, 0.07), (0, 0.295, 0.09), (0, 0.345, 0.105)], (0, 0.345, 0.105), (0, 0.37, 0.14), (0, 0.24, -0.09), (0, 0.31, -0.17), (0, 0.20, 0))
        self.leg((0.042, 0.150, -0.005), (0.045, 0.095, -0.030), (0.045, 0.0, -0.008), 0.024, 0.009, 0.0055, 0.046, 0.02)
        self.wing((0.055, 0.25, 0.03), 0.20, 0.13, sweep=0.2, tip=0.45, ns=5)

    def shape_weights(self, w, col, p):
        y, z = p[:, 1], p[:, 2]
        head = ramp(y + z * 0.3, 0.375, 0.395)
        for name, i in col.items():
            w[:, i] *= 1 - head if name != 'head' else 1
        w[:, col['head']] = np.maximum(w[:, col['head']], head)
        tail = ramp(-z + (y - 0.24) * 0.6, 0.11, 0.15)
        for name, i in col.items():
            w[:, i] *= 1 - tail if name != 'tail' else 1
        w[:, col['tail']] = np.maximum(w[:, col['tail']], tail)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax, up = np.abs(x), n[:, 1]
        body, light, dark, neck, tailc = [
            (srgb('#8f5632'), srgb('#b98452'), srgb('#5e3520'), srgb('#bf8a48'), srgb('#2f2a26')),   # fulva
            (srgb('#b3ab9a'), srgb('#c4bdac'), srgb('#8d8474'), srgb('#bbb3a1'), srgb('#a69d8b')),   # bianca
            (srgb('#4a4c50'), srgb('#9c9a94'), srgb('#26282c'), srgb('#6b6c6e'), srgb('#232528')),   # nera barrata
        ][variant]
        colour = np.tile(body, (len(p), 1))
        mixin(colour, light, ramp(clouds(p, 0.07, 3 + variant, 2), 0.45, 0.8) * 0.7)
        mixin(colour, dark, ramp(clouds(p, 0.06, 9, 2), 0.5, 0.2) * 0.5)
        # Penne: scendono dal collo verso la coda
        flow = np.tile(np.array([0, -0.5, -1], dtype=np.float32), (len(p), 1))
        flow[z < -0.09] = (0, 0.75, -0.65)
        flow[(y > 0.24) & (z > 0.03)] = (0, -1, -0.15)
        edge = scales(p, flow, 0.022, 5)
        if variant == 2:
            bars = np.sin((p * flow / np.linalg.norm(flow, axis=1, keepdims=True)).sum(axis=1) * 330 + clouds(p, 0.03, 2, 1) * 5)
            mixin(colour, light, ramp(bars, 0.1, 0.5) * 0.75)
        mixin(colour, dark, edge * (0.5 if variant != 1 else 0.3))
        # Mantellina del collo, più chiara e a fili
        hackle = ramp(y, 0.235, 0.275) * ramp(z, 0.02, 0.06)
        strand = hairs(p, np.tile(np.array([0, -1, -0.2], dtype=np.float32), (len(p), 1)), 0.012, 7, 7)
        mixin(colour, neck * (0.85 + 0.35 * strand)[:, None], hackle * 0.85)
        # Coda e remiganti dell'ala chiusa
        tail = ramp(-z + (y - 0.24) * 0.5, 0.10, 0.14)
        fan = hairs(p, np.tile(np.array([0, 0.75, -0.65], dtype=np.float32), (len(p), 1)), 0.014, 11, 8)
        mixin(colour, tailc * (0.8 + 0.5 * fan)[:, None], tail * 0.9)
        folded = blob(np.stack([ax, y, z], axis=1), (0.075, 0.205, -0.03), (0.04, 0.05, 0.09))
        mixin(colour, dark * 0.9 + light * 0.1 * fan[:, None], folded * ramp(y, 0.215, 0.19) * 0.6)
        # Ala aperta: copritrici come il corpo, remiganti più scure a fasce
        wing = part == self.tag('ala')
        s, c = self.wing_uv(p)
        quill = 0.5 + 0.5 * np.sin(s * 46)
        feathers = tailc * 0.7 + body * 0.5
        mixin(colour, feathers * (0.75 + 0.4 * quill)[:, None], wing * ramp(c, 0.3, 0.45))
        # Ombra propria
        colour *= (1 - 0.3 * ramp(up, -0.2, -0.9) * ramp(y, 0.06, 0.12))[:, None]
        # Cresta, bargigli e faccia rossi; becco e zampe gialli
        red = np.maximum.reduce([ramp(y, 0.385, 0.392) * ramp(ax, 0.012, 0.007), blob(np.stack([ax, y, z], axis=1), (0.006, 0.332, 0.137), (0.012, 0.02, 0.014)),
                                 near(np.stack([ax, y, z], axis=1), (0.02, 0.366, 0.127), 0.006, 0.012) * 0.75])
        mixin(colour, srgb('#a9342c') * (0.85 + 0.3 * clouds(p, 0.01, 4, 1))[:, None], red)
        mixin(colour, srgb('#c9a35c'), ramp(z + (0.36 - y) * 0.2, 0.139, 0.144) * ramp(y, 0.342, 0.348))
        legs = (part == self.tag('zampa'))
        mixin(colour, srgb('#b9984f'), legs.astype(np.float32))
        return colour

    def paint_eye(self, r, a):
        c = srgb('#b0672a') + (srgb('#2a1a10') - srgb('#b0672a')) * ramp(r, 0.7, 0.95)[:, None]
        return c + (srgb('#0b0908') - c) * ramp(r, 0.5, 0.38)[:, None]


# ── il piccione ──

class Pigeon(Bird):
    def __init__(self):
        super().__init__('pigeon', (0, -0.004, -0.22), (0.08, 0.23, 0.13), 0.002, 760, side=512)
        f = self.f
        f.add(Ellipsoid((0, 0.105, -0.005), (0.050, 0.050, 0.088), rot_x(-0.28)), k=0.015)
        f.add(Ellipsoid((0, 0.118, 0.042), (0.044, 0.046, 0.040)), k=0.02)  # petto gonfio
        f.add(Ellipsoid((0.040, 0.112, -0.03), (0.014, 0.030, 0.075), rot_x(-0.22)), k=0.008)  # ala chiusa
        f.add(Cone((0, 0.100, -0.07), (0, 0.062, -0.185), 0.030, 0.024, flat=(1, 0.3, 1)), k=0.015)  # coda
        f.add(Cone((0, 0.135, 0.048), (0, 0.180, 0.066), 0.030, 0.021), k=0.02)
        f.add(Ellipsoid((0, 0.190, 0.072), (0.0195, 0.0205, 0.0235)), k=0.01)
        f.add(Cone((0, 0.187, 0.090), (0, 0.181, 0.112), 0.0062, 0.0022), k=0.004)
        f.add(Ellipsoid((0, 0.1905, 0.094), (0.0055, 0.0035, 0.006)), k=0.003)  # cera
        self.eye((0.0165, 0.193, 0.079), 0.0042, 1.3, 'head')
        self.spine([(0, 0.135, 0.045), (0, 0.160, 0.058), (0, 0.180, 0.066)], (0, 0.180, 0.066), (0, 0.195, 0.095), (0, 0.10, -0.07), (0, 0.065, -0.18), (0, 0.105, 0))
        self.leg((0.024, 0.072, -0.004), (0.026, 0.046, -0.020), (0.026, 0.0, -0.008), 0.014, 0.006, 0.0038, 0.030, 0.014)
        self.wing((0.032, 0.132, 0.03), 0.31, 0.135, sweep=0.3, tip=0.22, ns=6, fingers=0)

    def shape_weights(self, w, col, p):
        y, z = p[:, 1], p[:, 2]
        head = ramp(y + z * 0.3, 0.198, 0.208)
        tail = ramp(-z, 0.085, 0.11)
        for name, i in col.items():
            w[:, i] *= (1 - head if name != 'head' else 1) * (1 - tail if name != 'tail' else 1)
        w[:, col['head']] = np.maximum(w[:, col['head']], head)
        w[:, col['tail']] = np.maximum(w[:, col['tail']], tail)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax, up = np.abs(x), n[:, 1]
        q = np.stack([ax, y, z], axis=1)
        grey, pale, slate = srgb('#76808d'), srgb('#959da8'), srgb('#474d58')
        colour = np.tile(grey, (len(p), 1))
        mixin(colour, pale, ramp(clouds(p, 0.05, 3, 2), 0.45, 0.8) * 0.6)
        # Testa e collo più scuri; il collo cangiante, verde in alto e viola sul petto
        front = ramp(z + (y - 0.12) * 0.6, 0.035, 0.06)
        mixin(colour, slate, front * 0.85)
        sheen = ramp(y, 0.125, 0.145) * ramp(y, 0.185, 0.165) * ramp(z, 0.02, 0.04)
        shimmer = clouds(p, 0.012, 5, 2)
        mixin(colour, srgb('#3f7a62') * (0.8 + 0.5 * shimmer)[:, None], sheen * ramp(y, 0.145, 0.165) * 0.8)
        mixin(colour, srgb('#7a4a80') * (0.8 + 0.5 * shimmer)[:, None], sheen * ramp(y, 0.16, 0.14) * 0.7)
        # Ala chiusa: chiara, con due barre scure; groppone bianco, coda con la punta scura
        folded = blob(q, (0.045, 0.112, -0.035), (0.03, 0.04, 0.09))
        mixin(colour, pale, folded * 0.7)
        bars = np.maximum(ramp(np.abs(z + 0.045 + (y - 0.11) * 0.5), 0.011, 0.005), ramp(np.abs(z + 0.082 + (y - 0.11) * 0.5), 0.011, 0.005)) * ramp(ax, 0.02, 0.035) * ramp(y, 0.135, 0.12)
        mixin(colour, srgb('#2f323a'), bars * 0.9)
        mixin(colour, srgb('#d8d8d4'), blob(p, (0, 0.118, -0.075), (0.03, 0.02, 0.03)) * 0.8)
        mixin(colour, srgb('#33363e'), ramp(-z, 0.155, 0.17) * 0.9)
        mixin(colour, slate, ramp(-z, 0.10, 0.12) * ramp(-z, 0.17, 0.15) * 0.4)
        # Ali aperte: grigio chiaro, le due barre, punte scure
        wing = (part == self.tag('ala')).astype(np.float32)
        s, c = self.wing_uv(p)
        wcol = pale * (0.9 + 0.15 * np.sin(s * 60))[:, None]
        mixin(wcol, srgb('#3a3d46'), np.maximum(ramp(np.abs(c - 0.55), 0.09, 0.02), ramp(np.abs(c - 0.8), 0.09, 0.02)) * ramp(s, 0.5, 0.3) * 0.65)
        mixin(wcol, slate, ramp(s, 0.45, 0.85) * 0.8 + ramp(c, 0.85, 1.0) * 0.5)
        mixin(colour, wcol, wing)
        colour *= (1 - 0.3 * ramp(up, -0.2, -0.9) * ramp(y, 0.04, 0.08) * (1 - wing))[:, None]
        # Becco scuro con la cera bianca, zampe rosse
        mixin(colour, srgb('#3a3536'), ramp(z, 0.091, 0.096) * ramp(y, 0.172, 0.178))
        mixin(colour, srgb('#d9d6cf'), near(p, (0, 0.192, 0.094), 0.004, 0.007))
        mixin(colour, srgb('#b5544a'), (part == self.tag('zampa')).astype(np.float32))
        mixin(colour, slate * 0.9, (part == self.tag('gamba')).astype(np.float32) * 0.6)
        return colour

    def paint_eye(self, r, a):
        c = srgb('#c8642a') + (srgb('#3a2a25') - srgb('#c8642a')) * ramp(r, 0.75, 0.95)[:, None]
        return c + (srgb('#0b0908') - c) * ramp(r, 0.52, 0.4)[:, None]


# ── la cornacchia ──

class Crow(Bird):
    def __init__(self):
        super().__init__('crow', (0, -0.006, -0.30), (0.11, 0.34, 0.22), 0.003, 800, side=512)
        f = self.f
        f.add(Ellipsoid((0, 0.160, -0.005), (0.066, 0.066, 0.120), rot_x(-0.33)), k=0.02)
        f.add(Ellipsoid((0, 0.180, 0.055), (0.056, 0.058, 0.050)), k=0.03)
        f.add(Ellipsoid((0.054, 0.170, -0.04), (0.018, 0.040, 0.105), rot_x(-0.28)), k=0.01)
        f.add(Cone((0, 0.150, -0.10), (0, 0.085, -0.265), 0.040, 0.034, flat=(1, 0.28, 1)), k=0.02)
        f.add(Cone((0, 0.205, 0.062), (0, 0.262, 0.092), 0.042, 0.031), k=0.03)
        f.add(Ellipsoid((0, 0.276, 0.100), (0.029, 0.029, 0.036), rot_x(0.2)), k=0.014)
        # Becco grosso, appena arcuato
        f.add(Cone((0, 0.272, 0.128), (0, 0.262, 0.178), 0.0125, 0.0040, flat=(0.8, 1, 1)), k=0.008)
        f.add(Cone((0, 0.280, 0.118), (0, 0.270, 0.150), 0.010, 0.006, flat=(0.9, 1, 1)), k=0.008)
        self.eye((0.0245, 0.282, 0.113), 0.0055, 1.2, 'head')
        self.spine([(0, 0.205, 0.060), (0, 0.235, 0.078), (0, 0.262, 0.092)], (0, 0.262, 0.092), (0, 0.285, 0.13), (0, 0.15, -0.10), (0, 0.09, -0.26), (0, 0.16, 0))
        self.leg((0.034, 0.112, -0.006), (0.037, 0.070, -0.032), (0.037, 0.0, -0.010), 0.020, 0.008, 0.0050, 0.044, 0.024)
        self.wing((0.045, 0.200, 0.04), 0.43, 0.19, sweep=0.22, tip=0.35, ns=6, fingers=5)

    def shape_weights(self, w, col, p):
        y, z = p[:, 1], p[:, 2]
        head = ramp(y + z * 0.3, 0.285, 0.30)
        tail = ramp(-z, 0.125, 0.16)
        for name, i in col.items():
            w[:, i] *= (1 - head if name != 'head' else 1) * (1 - tail if name != 'tail' else 1)
        w[:, col['head']] = np.maximum(w[:, col['head']], head)
        w[:, col['tail']] = np.maximum(w[:, col['tail']], tail)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax, up = np.abs(x), n[:, 1]
        q = np.stack([ax, y, z], axis=1)
        # Cornacchia grigia: corpo cenere, testa, gola, ali e coda neri con un riflesso blu
        ash, pale, black, blue = srgb('#9a968f'), srgb('#b5b0a6'), srgb('#1c1d22'), srgb('#2c3a4c')
        colour = np.tile(ash, (len(p), 1))
        mixin(colour, pale, ramp(clouds(p, 0.06, 3, 2), 0.45, 0.8) * 0.6)
        flow = np.tile(np.array([0, -0.5, -1], dtype=np.float32), (len(p), 1))
        mixin(colour, ash * 0.75, scales(p, flow, 0.03, 4) * 0.5)
        ink = black + (blue - black) * (ramp(clouds(p, 0.04, 8, 2), 0.4, 0.8) * ramp(up, 0.0, 0.8))[:, None]
        hood = np.maximum(ramp(y + z * 0.45 + (clouds(p, 0.02, 6, 2) - 0.5) * 0.02, 0.262, 0.275),
                          ramp(z + (clouds(p, 0.02, 7, 2) - 0.5) * 0.02, 0.075, 0.09) * ramp(y, 0.15, 0.17) * ramp(ax, 0.035, 0.02))  # pettorina
        folded = blob(q, (0.058, 0.168, -0.045), (0.035, 0.05, 0.125))
        tail = ramp(-z + (0.16 - y) * 0.3, 0.115, 0.14)
        wing = (part == self.tag('ala')).astype(np.float32)
        s, c = self.wing_uv(p)
        mixin(colour, ink, np.maximum.reduce([hood, ramp(folded, 0.15, 0.4), tail]))
        mixin(colour, ink * (0.85 + 0.5 * (0.5 + 0.5 * np.sin(s * 70)))[:, None], wing)
        mixin(colour, ash * 0.8, wing * ramp(c, 0.35, 0.15) * ramp(s, 0.5, 0.2) * 0.5)
        colour *= (1 - 0.3 * ramp(up, -0.2, -0.9) * ramp(y, 0.05, 0.1) * (1 - wing))[:, None]
        mixin(colour, srgb('#202024'), ramp(z, 0.124, 0.13) * ramp(y, 0.25, 0.257))
        mixin(colour, srgb('#26262a'), np.maximum(part == self.tag('zampa'), part == self.tag('gamba')).astype(np.float32))
        return colour


# ── l'airone cenerino ──

class Heron(Bird):
    def __init__(self):
        super().__init__('heron', (0, -0.01, -0.36), (0.12, 1.02, 0.36), 0.004, 900, side=512)
        f = self.f
        f.add(Ellipsoid((0, 0.560, -0.01), (0.072, 0.082, 0.175), rot_x(-0.62)), k=0.03)
        f.add(Ellipsoid((0, 0.600, 0.07), (0.060, 0.070, 0.070)), k=0.04)
        f.add(Ellipsoid((0.060, 0.565, -0.03), (0.020, 0.055, 0.150), rot_x(-0.62)), k=0.015)  # ala chiusa
        f.add(Cone((0, 0.50, -0.11), (0, 0.405, -0.225), 0.045, 0.030, flat=(1, 0.35, 1)), k=0.03)  # coda corta
        # Collo a S, tenuto raccolto
        neck = [(0, 0.640, 0.085), (0, 0.720, 0.165), (0, 0.790, 0.125), (0, 0.870, 0.095), (0, 0.925, 0.115)]
        radii = [0.040, 0.030, 0.024, 0.021, 0.021]
        for i in range(4):
            f.add(Cone(neck[i], neck[i + 1], radii[i], radii[i + 1]), k=0.02)
        # Piume lunghe del petto
        f.add(Cone((0, 0.62, 0.115), (0, 0.50, 0.105), 0.030, 0.010, flat=(1, 1, 0.6)), k=0.02)
        f.add(Ellipsoid((0, 0.935, 0.125), (0.022, 0.024, 0.036)), k=0.012)
        f.add(Cone((0, 0.930, 0.150), (0, 0.918, 0.275), 0.012, 0.0030, flat=(0.75, 1, 1)), k=0.008)  # becco a pugnale
        f.add(Cone((0, 0.948, 0.105), (0, 0.905, 0.035), 0.006, 0.003), k=0.006)  # ciuffo nero
        f.cut(Ellipsoid((0.0215, 0.940, 0.142), (0.004, 0.004, 0.0045)), k=0.002)
        self.eye((0.0185, 0.940, 0.1415), 0.0052, 1.2, 'head')
        self.bone('hips', (0, 0.56, 0), (0, 0.56, -0.04))
        self.chain(['neck1', 'neck2', 'neck3', 'neck4'], neck, 'hips')
        self.bone('head', neck[4], (0, 0.925, 0.2), 'neck4')
        self.bone('tail', (0, 0.50, -0.11), (0, 0.41, -0.22), 'hips')
        self.leg((0.034, 0.470, -0.02), (0.036, 0.265, -0.065), (0.036, 0.0, -0.025), 0.020, 0.008, 0.0060, 0.075, 0.035, spread=0.45)
        self.wing((0.05, 0.64, 0.03), 0.80, 0.30, sweep=0.12, tip=0.5, ns=7, fingers=5)

    def shape_weights(self, w, col, p):
        y, z = p[:, 1], p[:, 2]
        head = ramp(y + (z - 0.115) * 0.3, 0.905, 0.925) * ramp(z, 0.07, 0.10) + ramp(y, 0.89, 0.91) * ramp(z, 0.09, 0.07)
        head = np.clip(head, 0, 1)
        for name, i in col.items():
            w[:, i] *= 1 - head if name != 'head' else 1
        w[:, col['head']] = np.maximum(w[:, col['head']], head)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax, up = np.abs(x), n[:, 1]
        q = np.stack([ax, y, z], axis=1)
        grey, pale, white, black = srgb('#7f868e'), srgb('#9aa0a6'), srgb('#b9b6ad'), srgb('#25272c')
        colour = np.tile(grey, (len(p), 1))
        mixin(colour, pale, ramp(clouds(p, 0.09, 3, 2), 0.45, 0.8) * 0.6)
        flow = np.tile(np.array([0, -0.75, -0.65], dtype=np.float32), (len(p), 1))
        mixin(colour, grey * 0.72, scales(p, flow, 0.05, 4) * 0.45)
        long = hairs(p, flow, 0.02, 6, 9)
        mixin(colour, pale * 1.05, ramp(long, 0.6, 0.75) * ramp(y, 0.62, 0.52) * 0.5)
        # Collo e testa bianchi, con la riga nera sopra l'occhio che finisce nel ciuffo e le gocce scure sulla gola
        neck = ramp(y + z * 0.4, 0.655, 0.70)
        mixin(colour, white, np.maximum(neck, ramp(z, 0.06, 0.10) * ramp(y, 0.47, 0.52) * ramp(ax, 0.05, 0.03)) * 0.92)
        drops = ramp(clouds(p * np.array([3, 1, 3], dtype=np.float32), 0.03, 12, 2), 0.62, 0.7) * ramp(np.abs(n[:, 2]) * 0 + n[:, 2], 0.3, 0.7) * ramp(ax, 0.02, 0.008) * ramp(y, 0.60, 0.68) * ramp(y, 0.90, 0.84)
        mixin(colour, black, drops * 0.8)
        brow = ramp(y, 0.945, 0.952) * ramp(ax, 0.006, 0.012) * ramp(z, 0.16, 0.14) + ramp(z, 0.105, 0.095) * ramp(y, 0.90, 0.92)
        mixin(colour, black, np.clip(brow, 0, 1))
        # Spalla nera, remiganti scure sull'ala chiusa
        mixin(colour, black, blob(q, (0.062, 0.612, 0.06), (0.022, 0.03, 0.06)) * 0.6)
        mixin(colour, srgb('#4a5058'), blob(q, (0.064, 0.50, -0.11), (0.03, 0.07, 0.10)) * 0.8)
        wing = (part == self.tag('ala')).astype(np.float32)
        s, c = self.wing_uv(p)
        wcol = grey * (0.95 + 0.12 * np.sin(s * 80))[:, None]
        mixin(wcol, srgb('#30343b') * (0.9 + 0.25 * np.sin(s * 80))[:, None], np.maximum(ramp(c, 0.4, 0.55), ramp(s, 0.75, 0.95)))
        mixin(wcol, white, ramp(c, 0.08, 0.0) * ramp(s, 0.3, 0.45) * ramp(s, 0.6, 0.5) * 0.8)
        mixin(colour, wcol, wing)
        colour *= (1 - 0.28 * ramp(up, -0.2, -0.9) * ramp(y, 0.3, 0.45) * (1 - wing))[:, None]
        # Becco giallo aranciato, zampe bruno verdastre
        mixin(colour, srgb('#c9a03c') * (1 - 0.3 * ramp(up, 0.2, 0.8))[:, None], ramp(z, 0.150, 0.158) * ramp(y, 0.895, 0.905))
        mixin(colour, srgb('#d8c060'), near(q, (0.019, 0.94, 0.142), 0.006, 0.012) * 0.7)
        mixin(colour, srgb('#8a7f58'), (part == self.tag('zampa')).astype(np.float32))
        mixin(colour, pale, (part == self.tag('gamba')).astype(np.float32) * 0.8)
        return colour

    def paint_eye(self, r, a):
        c = srgb('#d9b83a') + (srgb('#3a3020') - srgb('#d9b83a')) * ramp(r, 0.8, 0.97)[:, None]
        return c + (srgb('#0b0908') - c) * ramp(r, 0.45, 0.33)[:, None]



# ───────────────────────── il riccio ─────────────────────────

class Hedgehog(Animal):
    def __init__(self):
        super().__init__('hedgehog', (0, -0.004, -0.14), (0.09, 0.14, 0.16), 0.002, 480, side=512)
        self.eye_mesh = (2, 6)
        f = self.f
        f.add(Ellipsoid((0, 0.058, -0.008), (0.062, 0.054, 0.098)), k=0.01)
        f.add(Ellipsoid((0, 0.036, -0.010), (0.060, 0.030, 0.090)), k=0.012)  # la gonna: il ventre sfiora terra
        f.add(Ellipsoid((0, 0.050, 0.065), (0.040, 0.040, 0.050)), k=0.02)  # testa
        f.add(Cone((0, 0.044, 0.095), (0, 0.036, 0.138), 0.020, 0.0065), k=0.012)  # muso a punta
        f.add(Ellipsoid((0, 0.038, 0.141), (0.006, 0.0055, 0.0055)), k=0.003)  # naso
        f.add(Ellipsoid((0.030, 0.078, 0.072), (0.010, 0.012, 0.006), rot_y(0.5)), k=0.004)  # orecchio
        self.eye((0.0215, 0.058, 0.103), 0.0050, 0.95, 'head')
        self.bone('hips', (0, 0.06, 0.0), (0, 0.06, -0.05))
        self.bone('rear', (0, 0.06, -0.02), (0, 0.06, -0.10), 'hips')
        self.bone('chest', (0, 0.06, 0.02), (0, 0.055, 0.07), 'hips')
        self.bone('head', (0, 0.055, 0.07), (0, 0.04, 0.14), 'chest')
        # Zampe corte: si vedono appena sotto il mantello
        for name, z, parent in (('legF', 0.055, 'chest'), ('legB', -0.060, 'rear')):
            top, foot = np.array((0.032, 0.024, z)), np.array((0.034, 0.0, z + 0.004))
            self.part(tube([top, foot + (0, 0.008, 0)], [0.010, 0.007], 4), name + 'L', both=True, tag='zampa')
            self.part(tube([foot + (0, 0.006, -0.004), foot + (0, 0.004, 0.012), foot + (0, 0.003, 0.020)], [0.007, 0.007, 0.003], 4), name + 'L', both=True, tag='zampa')
            for side, s in (('L', 1), ('R', -1)):
                self.bone(f'{name}{side}', tuple(top * (s, 1, 1)), tuple(foot * (s, 1, 1)), parent, auto=False)
        # Aculei: lame piegate fitte sul dorso, coricate all'indietro; scendono sui fianchi fin quasi a terra
        rng = np.random.default_rng(7)
        c, r = np.array((0, 0.058, -0.008)), np.array((0.064, 0.058, 0.100))
        made = 0
        while made < 400:
            u, v = rng.uniform(-1, 1), rng.uniform(0, 1)
            lat = math.acos(u)  # lungo il corpo: 0 davanti, π dietro
            lon = (v - 0.5) * 3.7  # attorno al dorso
            d = np.array((math.sin(lat) * math.sin(lon), math.sin(lat) * math.cos(lon), math.cos(lat)))
            if d[1] < -0.55 or d[2] > 0.80 or (d[2] > 0.55 and d[1] < 0.5):
                continue
            base = c + d * r * 0.95
            if base[1] < 0.012:
                continue
            normal = d / r
            normal /= np.linalg.norm(normal)
            lean = normal * 0.8 + np.array((0, 0.05, -0.8)) + rng.normal(0, 0.16, 3)
            lean /= np.linalg.norm(lean)
            long, wide = rng.uniform(0.020, 0.030), rng.uniform(0.0035, 0.0050)
            side = np.cross(lean, normal)
            side /= np.linalg.norm(side) + 1e-9
            tip = base + lean * long
            points = [base - side * wide - normal * 0.003, base + normal * 0.004, base + side * wide - normal * 0.003, tip]
            w_rear, w_chest = float(ramp(np.float64(-base[2]), -0.01, 0.05)), float(ramp(np.float64(base[2]), 0.0, 0.05))
            weights = {'rear': w_rear, 'chest': w_chest, 'hips': max(0.0, 1 - w_rear - w_chest)}
            self.part((points, [(0, 1, 3), (1, 2, 3)]), (lambda q, w=weights: w), flat=True, tag='aculeo')
            made += 1

    def refine(self, body):
        w, col, p = self.weights(body)
        z, y = p[:, 2], p[:, 1]
        # Tre tratti lungo il corpo, raccordati; il muso segue la testa
        rear, chest, head = ramp(-z, -0.01, 0.05), ramp(z, 0.0, 0.05), ramp(z + (0.06 - y) * 0.5, 0.075, 0.10)
        w[:] = 0
        w[:, col['rear']] = rear
        w[:, col['chest']] = chest * (1 - head)
        w[:, col['head']] = head
        w[:, col['hips']] = np.maximum(1 - rear - chest, 0)
        self.set_weights(body, w)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax, up = np.abs(x), n[:, 1]
        q = np.stack([ax, y, z], axis=1)
        fur, pale, dark = srgb('#a88a66'), srgb('#c9b28c'), srgb('#4e3f33')
        colour = np.tile(fur, (len(p), 1))
        mixin(colour, pale, ramp(clouds(p, 0.03, 3, 2), 0.45, 0.8) * 0.6)
        # Sotto gli aculei la pelle è scura
        coat = np.clip(ramp(y + (0.03 - z) * 0.5 + (clouds(p, 0.02, 5, 2) - 0.5) * 0.02, 0.035, 0.05) * ramp(z, 0.085, 0.07) + ramp(z, 0.07, 0.05) * ramp(y, 0.03, 0.045), 0, 1)
        mixin(colour, dark * (0.8 + 0.5 * clouds(p, 0.012, 9, 2))[:, None], coat)
        # Aculei: scuri alla base, una fascia chiara, la punta bruna; sotto, il corpo è picchiettato allo stesso modo
        spine = part == self.tag('aculeo')
        out = np.linalg.norm((p - np.array((0, 0.058, -0.008))) / np.array((0.064, 0.058, 0.100)), axis=1)
        quill = srgb('#3d3027') + (srgb('#cdbb95') - srgb('#3d3027')) * ramp(out, 1.0, 1.12)[:, None]
        quill += (srgb('#7a654c') - quill) * ramp(out, 1.2, 1.3)[:, None]
        quill *= (0.85 + 0.3 * clouds(p, 0.01, 11, 2))[:, None]
        colour[spine] = quill[spine]
        speck = ramp(clouds(p, 0.004, 13, 3), 0.42, 0.7) * coat * (~spine)
        mixin(colour, srgb('#b3a07c'), speck * 0.7)
        # Mascherina scura dagli occhi al naso, naso nero, zampe
        mask = blob(q, (0.012, 0.052, 0.112), (0.02, 0.014, 0.03))
        mixin(colour, srgb('#6a5442'), mask * 0.7)
        mixin(colour, srgb('#1e1716'), near(p, (0, 0.038, 0.142), 0.005, 0.008))
        mixin(colour, srgb('#2a201c'), near(q, (0.0215, 0.058, 0.103), 0.0055, 0.009) * 0.8)
        mixin(colour, srgb('#7a6250'), (part == self.tag('zampa')).astype(np.float32))
        colour *= (1 - 0.35 * ramp(up, -0.2, -0.9) * (~spine))[:, None]
        return colour


# ───────────────────────── la lucertola ─────────────────────────

class Lizard(Animal):
    def __init__(self):
        super().__init__('lizard', (0, -0.003, -0.13), (0.03, 0.03, 0.075), 0.001, 420, side=256)
        self.eye_mesh = (2, 5)
        f = self.f
        # Tronco schiacciato, collo appena segnato, testa a cuneo, coda lunga
        f.add(Ellipsoid((0, 0.0085, 0.0), (0.0095, 0.0065, 0.028)), k=0.004)
        f.add(Ellipsoid((0, 0.0085, 0.028), (0.0070, 0.0055, 0.012)), k=0.004)
        f.add(Ellipsoid((0, 0.0095, 0.042), (0.0068, 0.0052, 0.011)), k=0.003)
        f.add(Cone((0, 0.0090, 0.046), (0, 0.0075, 0.060), 0.0048, 0.0022, flat=(1, 0.8, 1)), k=0.003)
        f.add(Cone((0, 0.0080, -0.022), (0, 0.0045, -0.070), 0.0062, 0.0034), k=0.004)
        f.add(Cone((0, 0.0045, -0.070), (0, 0.0022, -0.122), 0.0034, 0.0009), k=0.002)
        self.eye((0.0052, 0.0118, 0.047), 0.0016, 1.2, 'head')
        self.bone('hips', (0, 0.008, -0.018), (0, 0.008, -0.03))
        self.chain(['spine', 'chest', 'head'], [(0, 0.008, -0.018), (0, 0.008, 0.005), (0, 0.0085, 0.03), (0, 0.008, 0.06)], 'hips')
        self.chain([f'tail{i + 1}' for i in range(4)], [(0, 0.008 - 0.0015 * i, -0.022 - 0.025 * i) for i in range(5)], 'hips')
        # Zampe larghe: braccio in fuori, avambraccio giù, dita lunghe
        for name, z, parent, fwd in (('legF', 0.022, 'chest', 1), ('legB', -0.020, 'hips', -1)):
            top, elbow = np.array((0.006, 0.0075, z)), np.array((0.017, 0.0075, z + 0.004 * fwd))
            foot = np.array((0.021, 0.0012, z + 0.010 * fwd))
            self.part(tube([top, elbow, foot], [0.0030, 0.0022, 0.0015], 4), name + 'L', both=True, tag='zampa')
            for a in (-0.7, 0.0, 0.7):
                d = np.array((math.sin(a + 0.5), 0, math.cos(a + 0.5) * fwd))
                self.part(tube([foot, foot + d * 0.009], [0.0011, 0.0004], 3), name + 'L', both=True, tag='zampa')
            for side, s in (('L', 1), ('R', -1)):
                self.bone(f'{name}{side}', tuple(top * (s, 1, 1)), tuple(foot * (s, 1, 1)), parent, auto=False)

    def paint(self, p, n, part, variant=0):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ax, up = np.abs(x), n[:, 1]
        olive, brown, dark, belly = srgb('#7c7a4e'), srgb('#8a6e4a'), srgb('#3a3226'), srgb('#c9c2a0')
        colour = np.tile(olive, (len(p), 1))
        mixin(colour, brown, ramp(clouds(p, 0.012, 3, 2), 0.4, 0.7) * 0.8)
        # Fianchi a macchie scure, una riga chiara sopra, il dorso picchiettato
        side = ramp(up, 0.75, 0.35) * ramp(up, -0.3, 0.1)
        mixin(colour, dark, side * ramp(clouds(p, 0.006, 5, 2), 0.42, 0.55) * 0.85)
        mixin(colour, srgb('#a8a070'), ramp(np.abs(ax - 0.0045 * ramp(z, -0.12, -0.02)), 0.0018, 0.0008) * ramp(up, 0.5, 0.8) * 0.7)
        mixin(colour, dark, ramp(clouds(p, 0.004, 8, 2), 0.62, 0.7) * ramp(up, 0.5, 0.9) * 0.6)
        mixin(colour, belly, ramp(up, -0.1, -0.6))
        mixin(colour, brown * 0.8, (part == self.tag('zampa')).astype(np.float32) * 0.6)
        return colour * 0.78



# ───────────────────────── esportazione ─────────────────────────

BUILDERS = {'dog': Dog, 'hen': Hen, 'pigeon': Pigeon, 'crow': Crow, 'heron': Heron, 'hedgehog': Hedgehog, 'lizard': Lizard}


# ───────────────────────── il manto del gatto anziano ─────────────────────────

KIRA = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models', 'kira.glb'))
AYUMI = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'tex', 'ayumi.png'))
GINGER = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'tex', 'rosso.png'))


def old_cat_coat(side=1024):
    """Rosso tigrato con muso, petto e zampe chiari, dipinto sulle UV del modello di Kira così com'è su disco.
    Naso, interno delle orecchie, bocca e contorno degli occhi sono ripresi dal manto di Ayumi, che sta sulle stesse UV."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=KIRA)
    body = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    joint = lambda name: np.array((rig.data.bones[name].head_local.x, rig.data.bones[name].head_local.z, -rig.data.bones[name].head_local.y))
    head, tail, hips = joint('head'), joint('tail1'), joint('hips')
    mesh = body.data
    # Gli occhi hanno un materiale e delle UV tutte loro: qui si dipinge solo il pelo
    eyes = [i for i, m in enumerate(mesh.materials) if m.name.startswith('ambra')]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in eyes], context='FACES')
    bm.to_mesh(mesh)
    bm.free()
    pos, nor, _, hit = texel_map(mesh, side, np.zeros(len(mesh.vertices), dtype=np.int16))
    p = pos.reshape(-1, 3)
    n = nor.reshape(-1, 3) / np.maximum(np.linalg.norm(nor.reshape(-1, 3), axis=1, keepdims=True), 1e-6)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    ax, up = np.abs(x), n[:, 1]
    long = float(head[2] - tail[2])  # dalla coda alla nuca: la misura della gatta
    orange, deep, cream, grey = srgb('#a2693a'), srgb('#6b3c1d'), srgb('#bfae92'), srgb('#aaa091')
    colour = np.tile(orange, (len(p), 1))
    mixin(colour, srgb('#b27d4c'), ramp(clouds(p, long * 0.3, 3, 2), 0.45, 0.8) * 0.6)
    wob = (clouds(p, long * 0.16, 5, 2) - 0.5) * long * 0.22
    # Tigrature: fasce che scendono dai fianchi, anelli su zampe e coda, la riga scura lungo la schiena
    trunk = ramp(z, tail[2] - long * 0.02, tail[2] + long * 0.08) * ramp(z, head[2] + long * 0.02, head[2] - long * 0.1)
    bands = ramp(np.sin((z + wob + ax * 0.5) / long * 30), 0.05, 0.9) * trunk * ramp(up, -0.5, 0.0)
    low = ramp(y, hips[1] * 0.62, hips[1] * 0.45) * ramp(z, tail[2], tail[2] + long * 0.05)
    rings = ramp(np.sin((y + wob * 0.5) / long * 46), 0.2, 0.7) * low
    behind = ramp(z, tail[2] + long * 0.02, tail[2] - long * 0.06)
    along = np.linalg.norm(p - tail, axis=1)
    tail_rings = ramp(np.sin(along / long * 34), 0.1, 0.6) * behind
    ridge = ramp(ax, long * 0.05, long * 0.015) * ramp(up, 0.6, 0.9) * trunk
    # La fronte: righe sottili verso la nuca
    brow = ramp(np.sin(ax / long * 95 + 0.6), 0.3, 0.8) * ramp(y, head[1] + long * 0.02, head[1] + long * 0.07) * ramp(z, head[2] - long * 0.02, head[2] + long * 0.06) * ramp(up, 0.2, 0.7)
    stripe = np.clip(np.maximum.reduce([bands, rings, tail_rings, ridge * 0.8, brow * 0.8]), 0, 1)
    mixin(colour, deep, stripe * (0.5 + 0.35 * clouds(p, long * 0.05, 31, 2)))
    # Chiaro: mento e muso, petto, ventre, la punta delle zampe
    muzzle = near(p, head + np.array((0, -long * 0.06, long * 0.2)), long * 0.07, long * 0.14)
    chest = blob(p, head + np.array((0, -long * 0.3, long * 0.02)), (long * 0.16, long * 0.22, long * 0.14))
    belly = ramp(up, -0.5, -0.9) * ramp(y, hips[1] * 0.3, hips[1] * 0.6)
    paws = ramp(y, long * 0.09, long * 0.04) * ramp(z, tail[2], tail[2] + long * 0.05)
    mixin(colour, cream, np.clip(muzzle + chest * 0.9 + belly * 0.8 + paws, 0, 1) * (0.75 + 0.25 * clouds(p, long * 0.06, 9, 2)))
    # Gli anni: il muso e le sopracciglia ingrigiti, il pelo un po' spento
    mixin(colour, grey, near(p, head + np.array((0, -long * 0.02, long * 0.2)), long * 0.05, long * 0.2) * 0.45)
    colour *= (0.9 + 0.2 * clouds(p, long * 0.03, 21, 2))[:, None]
    colour *= (1 - 0.25 * ramp(up, -0.2, -0.9))[:, None]
    # Smorzato: alla luce del gioco un rosso pieno diventa arancione acceso
    colour = (colour + (colour.mean(axis=1, keepdims=True) - colour) * 0.28) * 0.9
    rgb = np.clip(colour, 0, 1).reshape(side, side, 3)
    rgb[~hit] = rgb[hit].mean(axis=0)
    # I particolari del muso, dal manto di Ayumi: il rosa (naso, orecchie, bocca) e il bordo scuro degli occhi
    other = bpy.data.images.load(AYUMI)
    if other.size[0] == side:
        o = np.array(other.pixels[:], dtype=np.float32).reshape(side, side, 4)[:, :, :3]
        lum = o.mean(axis=2)
        pink = ramp(o[:, :, 0] - o[:, :, 1], 0.05, 0.14)
        face = near(p, head + np.array((0, 0, long * 0.15)), long * 0.14, long * 0.22).reshape(side, side)
        rim = ramp(lum, 0.42, 0.33) * ramp(o[:, :, 0] - o[:, :, 2], -0.03, 0.0) * face
        rgb += (o * np.array((0.95, 0.85, 0.85)) - rgb) * pink[:, :, None]
        rgb += (srgb('#4a3528') - rgb) * (rim * (1 - pink))[:, :, None] * 0.85
    image = bpy.data.images.new('rosso', side, side, alpha=False)
    image.pixels.foreach_set(np.concatenate([rgb, np.ones((side, side, 1), dtype=np.float32)], axis=-1).reshape(-1).astype(np.float32))
    image.file_format = 'PNG'
    image.filepath_raw = GINGER
    image.save()
    print(f'{GINGER}: {os.path.getsize(GINGER) / 1e6:.2f} MB, gatta lunga {long:.3f} m, testa {head}, coda {tail}')


def main():
    if '--manto' in ARGS:
        return old_cat_coat()
    os.makedirs(CACHE, exist_ok=True)
    for name, make in BUILDERS.items():
        path = os.path.join(CACHE, f'{name}.blend')
        if (ONLY and name not in ONLY) or (ONLY is None and '--riusa' in ARGS and os.path.exists(path)):
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        rig, body = make().build()
        bpy.data.libraries.write(path, {rig, body}, fake_user=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    missing = [name for name in BUILDERS if not os.path.exists(os.path.join(CACHE, f'{name}.blend'))]
    if missing:
        print('mancano in cache, niente esportazione:', ', '.join(missing))
        return
    for name in BUILDERS:
        with bpy.data.libraries.load(os.path.join(CACHE, f'{name}.blend')) as (src, dst):
            dst.objects = list(src.objects)
        for obj in dst.objects:
            bpy.context.scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_skins=True, export_animations=False, export_morph=False, export_tangents=False,
        export_image_format='JPEG', export_jpeg_quality=90, export_all_influences=False,
    )
    print(f'{OUT}: {os.path.getsize(OUT) / 1e6:.2f} MB')


main()
