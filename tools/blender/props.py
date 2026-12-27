# Oggetti di scena dei parcheggi: auto, Ape, carrello, cassonetto, bici, motorino, cassetta, bancale.
# Uso: blender -b -P tools/blender/props.py
# Coordinate di lavoro come nel gioco: x laterale, y alto, z muso. Metri.
# Per vertice: COLOR_0 (lineare) e _KIND (2 duro, 3 gomma, 7 legno, 10 vetro, +16 = ricolorabile).
import json
import math
import os
from types import SimpleNamespace as NS

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models', 'props.glb'))
SOLID = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'world', 'bodies.json'))
HARD, RUBBER, WOOD, GLASS, PAINT = 2, 3, 7, 10, 18
PI = math.pi


def lin(h):
    """Esadecimale sRGB → RGB lineare."""
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(int(h[i:i + 2], 16)) for i in (0, 2, 4))


def shade(v):
    return (v, v, v)


WHITE = shade(1)
TYRE, RIM, STEEL = lin('1c1c1e'), lin('8d9094'), lin('6f7275')
LAMP, TAIL, PLATE = lin('c9cfd0'), lin('7a2a24'), lin('d8d6cc')
BLACK, UNDER, DARK, GAP = lin('2a2b2d'), lin('141516'), lin('4a4c4e'), lin('303234')
PLASTIC, FRIT, LENS, LED, WELL = lin('3b3e40'), lin('1d2022'), lin('39444a'), lin('f6f6ee'), lin('2c2e30')
TAILLIT, MIRROR, AMBER, PANE = lin('c8463a'), lin('8fa3ad'), lin('d98a2b'), lin('456473')


# ───────────────────────── geometria di base ─────────────────────────

def box(c, s, sides='xXyYzZ'):
    a, b, d = (v / 2 for v in s)
    v = [(c[0] + i * a, c[1] + j * b, c[2] + k * d) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    f = {'x': (0, 1, 3, 2), 'X': (4, 6, 7, 5), 'y': (0, 4, 5, 1), 'Y': (2, 3, 7, 6), 'z': (0, 2, 6, 4), 'Z': (1, 5, 7, 3)}
    return v, [f[k] for k in sides]


def rbox(c, s, r, seg=1):
    """Scatola con gli spigoli smussati."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0] + c[0], v.co.y * s[1] + c[1], v.co.z * s[2] + c[2]))
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, affect='EDGES', profile=0.5)
    bm.verts.index_update()
    geo = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return geo


def loft(rings, cap0=True, cap1=True, closed=True):
    n = len(rings[0])
    v = [p for r in rings for p in r]
    f = []
    for k in range(len(rings) - 1):
        for i in range(n if closed else n - 1):
            a, b = k * n + i, k * n + (i + 1) % n
            f.append((a, b, b + n, a + n))
    if cap0:
        f.append(tuple(range(n)))
    if cap1:
        f.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    return v, f


def revolve(prof, n, c, axis='x'):
    """Profilo (raggio, quota lungo l'asse) ruotato; facce ordinate per anello e poi per spicchio."""
    def P(a, p, q):
        return {'x': (c[0] + a, c[1] + p, c[2] + q), 'y': (c[0] + q, c[1] + a, c[2] + p),
                'z': (c[0] + p, c[1] + q, c[2] + a)}[axis]
    v, idx = [], []
    for rho, a in prof:
        if rho < 1e-9:
            idx.append([len(v)] * n)
            v.append(P(a, 0, 0))
        else:
            idx.append([len(v) + j for j in range(n)])
            v += [P(a, rho * math.cos(2 * PI * j / n), rho * math.sin(2 * PI * j / n)) for j in range(n)]
    f = []
    for i in range(len(prof) - 1):
        for j in range(n):
            q = [idx[i][j], idx[i][(j + 1) % n], idx[i + 1][(j + 1) % n], idx[i + 1][j]]
            f.append(tuple(dict.fromkeys(q)))
    return v, f


def ngon(r, n, ph=0):
    return [(r * math.cos(ph + 2 * PI * i / n), r * math.sin(ph + 2 * PI * i / n)) for i in range(n)]


def rect(a, b):
    return [(-a, -b), (a, -b), (a, b), (-a, b)]


def arc(cy, cz, r, a0, a1, n, x=0):
    """Arco nel piano y–z: angolo in gradi da +z verso +y."""
    return [(x, cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)),
             cz + r * math.cos(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def sweep(path, prof, up=None, closed=False, caps=True):
    """Profilo trascinato lungo una spezzata con giunti a quartabuono."""
    P = [Vector(p) for p in path]
    n = len(P)

    def seg(i):
        return (P[(i + 1) % n] - P[i]).normalized()

    def cut(ring, i, din, dout):
        nrm = (din + dout).normalized()
        return [q + din * ((P[i] - q).dot(nrm) / din.dot(nrm)) for q in ring]
    d0 = seg(0)
    u = Vector(up) if up else Vector((1, 0, 0)) if abs(d0.x) < 0.9 else Vector((0, 1, 0))
    s = d0.cross(u).normalized()
    u = s.cross(d0)
    ring = [P[0] + s * a + u * b for a, b in prof]
    if closed:
        ring = cut(ring, 0, d0, seg(n - 1))
    rings = [ring]
    for i in range(1, n):
        ring = cut(ring, i, seg(i - 1), seg(i) if closed or i < n - 1 else seg(i - 1))
        rings.append(ring)
    if closed:
        rings.append(rings[0])
        v, f = loft(rings, False, False)
        m = n * len(prof)  # l'ultimo anello coincide col primo
        return v[:m], [tuple(i % m for i in q) for q in f]
    return loft(rings, caps, caps)


def tube(a, b, r, n=3, caps=False):
    return sweep([a, b], ngon(r, n), caps=caps)


# ───────────────────────── oggetto in costruzione ─────────────────────────

class Obj:
    def __init__(self, name, ao=None):
        self.name, self.ao = name, ao
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new('Col')
        self.kind = self.bm.loops.layers.float.new('_KIND')

    def paint(self, f, col, kind):
        for l in f.loops:
            l[self.col] = (*col, 1)
            l[self.kind] = kind

    def add(self, geo, col, kind, angle=40, out=None):
        """Aggiunge una parte; col e kind unici o uno per faccia; out = verso indicativo delle normali."""
        vs = [self.bm.verts.new(v) for v in geo[0]]
        fs = []
        for i, f in enumerate(geo[1]):
            face = self.bm.faces.new([vs[j] for j in f])
            self.paint(face, col[i] if isinstance(col, list) else col, kind[i] if isinstance(kind, list) else kind)
            fs.append(face)
        if out is None:
            bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        else:
            self.bm.normal_update()
            for f in fs:
                if f.normal.dot(Vector(out(f.calc_center_median()) if callable(out) else out)) < 0:
                    f.normal_flip()
        self.crease(fs, angle)
        return fs

    def crease(self, fs, angle):
        """Liscio sotto l'angolo dato, vivo sopra e dove cambia il tipo di superficie."""
        self.bm.normal_update()
        for f in fs:
            f.smooth = True
        for e in {e for f in fs for e in f.edges}:
            lf = e.link_faces
            e.smooth = (len(lf) == 2 and e.calc_face_angle(9) < math.radians(angle)
                        and lf[0].loops[0][self.kind] == lf[1].loops[0][self.kind])

    def add_mesh(self, me, angle):
        col, kd = me.color_attributes['Col'].data, me.attributes['_KIND'].data
        vs = [self.bm.verts.new(v.co) for v in me.vertices]
        fs = []
        for p in me.polygons:
            f = self.bm.faces.new([vs[i] for i in p.vertices])
            for l, li in zip(f.loops, p.loop_indices):
                l[self.col] = col[li].color
                l[self.kind] = round(kd[li].value)
            fs.append(f)
        self.crease(fs, angle)

    def tris(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def build(self):
        """Finta occlusione sulla vernice, centratura in z, passaggio agli assi di Blender."""
        zs = [v.co.z for v in self.bm.verts]
        self.shift = -(min(zs) + max(zs)) / 2
        for f in self.bm.faces:
            for l in f.loops:
                if self.ao and l[self.kind] == PAINT:
                    y0, y1, k = self.ao
                    t = min(max((l.vert.co.y - y0) / (y1 - y0), 0), 1)
                    c = l[self.col]
                    q = 1 - k * (1 - t * t * (3 - 2 * t))
                    l[self.col] = (*(max(v * q, 0.75) for v in c[:3]), 1)  # mai oltre −25%
        for v in self.bm.verts:
            v.co = Vector((v.co.x, -(v.co.z + self.shift), v.co.y))
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = 0
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        lo = [min(v.co[i] for v in self.bm.verts) for i in range(3)]
        hi = [max(v.co[i] for v in self.bm.verts) for i in range(3)]
        print(f'{self.name}: {self.tris()} tri, X {lo[0]:.3f}..{hi[0]:.3f} Y {lo[2]:.3f}..{hi[2]:.3f} '
              f'Z {-hi[1]:.3f}..{-lo[1]:.3f}')
        self.bm.free()
        return ob


def wheel(o, x, z, r, wd, side=1, n=18, steel=False, sym=False):
    """Ruota: x è la faccia esterna (o il centro se simmetrica)."""
    if sym:
        h = wd / 2
        prof = [(0, -h * 0.6), (0.56 * r, -h * 0.8), (0.9 * r, -h), (r, -h * 0.45),
                (r, h * 0.45), (0.9 * r, h), (0.56 * r, h * 0.8), (0, h * 0.6)]
        col = [RIM] * n + [TYRE] * (5 * n) + [RIM] * n
        kind = [HARD] * n + [RUBBER] * (5 * n) + [HARD] * n
    else:
        hub = 0.3 if steel else 0.17
        prof = [(0, 0.03), (hub * r, 0.03), (0.6 * r, 0.045), (0.67 * r, 0.012), (0.87 * r, 0),
                (r, 0.035), (r, wd - 0.02), (0, wd)]
        prof = [(p, -side * a) for p, a in prof]
        base = STEEL if steel else RIM
        col = ([RIM if steel else STEEL] * n + [BLACK if j % (4 if n % 4 == 0 else 3) == 0 else base for j in range(n)]
               + [base] * n + [TYRE] * (4 * n))
        kind = [HARD] * (3 * n) + [RUBBER] * (4 * n)
    o.add(revolve(prof, n, (x, r, z)), col, kind, 50)


# ───────────────────────── carrozzerie ─────────────────────────
# Una gabbia di poche sezioni, poi suddivisa: le curve vengono da lì. Mezza sezione, dal basso:
# 0 centro del fondo, 1 bordo del fondo, 2 brancardo, 3 fascia bassa, 4 fianco, 5 spalla, 6 cintura,
# 7 cornice del tetto, 8 tetto, 9 colmo. Dove non c'è abitacolo 7–9 sono la lamiera del cofano.

def station(z, w, yb, ys, yt, xr=None, sh=0.06, e=0.74, rail=0.07, c=0):
    """Sezione: mezza larghezza, fondo, cintura, colmo; xr = mezza larghezza del tetto (assente: cofano);
    sh rientro della spalla, e dove comincia il colmo del cofano, c spigolo vivo della sezione (0–1)."""
    return NS(**locals())


def half(t):
    h, xs = t.ys - t.yb, t.w - t.sh
    p = [(0, t.yb), (t.w - 0.13, t.yb), (t.w - 0.025, t.yb + min(0.05, h * 0.1)), (t.w - 0.004, t.yb + min(0.19, h * 0.3)),
         (t.w, t.yb + h * 0.55), (t.w - 0.012, t.ys - min(0.09, h * 0.15)), (xs, t.ys)]
    if t.xr:
        return p + [(t.xr, t.yt - t.rail), (t.xr * 0.6, t.yt - 0.012), (0, t.yt)]
    return p + [(xs * t.e, t.ys + (t.yt - t.ys) * 0.8), (xs * t.e * 0.5, t.ys + (t.yt - t.ys) * 0.97), (0, t.yt)]


def skin(S, level):
    """Scocca suddivisa: la rende dipinta (vetri con cornice) e nuda, per proiettarci sopra i particolari."""
    bm = bmesh.new()
    cr = bm.edges.layers.float.new('crease_edge')
    st, K = S.st, len(S.st)

    def endz(e, x, row):
        t = st[-e]
        return t.z - (1 - 2 * e) * (S.face[e][min(row, 6)] + S.bow[e] * min(abs(x) / (t.w - t.sh), 1.1) ** 2.5)
    sec = []
    for k, t in enumerate(st):
        e = 0 if k == 0 else 1 if k == K - 1 else None
        sec.append([(x, y, t.z if e is None else endz(e, x, i)) for i, (x, y) in enumerate(half(t))])
    R = [[bm.verts.new(p) for p in s] for s in sec]
    L = [[r[0]] + [bm.verts.new((-p[0], p[1], p[2])) for p in s[1:9]] + [r[9]] for s, r in zip(sec, R)]
    F, C = {}, {}
    for k in range(K - 1):
        for i in range(9):
            F[k, i, 0] = bm.faces.new((R[k][i], R[k][i + 1], R[k + 1][i + 1], R[k + 1][i]))
            F[k, i, 1] = bm.faces.new((L[k][i], L[k + 1][i], L[k + 1][i + 1], L[k][i + 1]))
    for e, k in ((0, 0), (1, K - 1)):
        s = sec[k]
        fr = [s[7][0] / s[6][0], s[8][0] / s[6][0], 0, -s[8][0] / s[6][0], -s[7][0] / s[6][0]]
        top = [s[7][1], s[8][1], s[9][1], s[8][1], s[7][1]]
        rows = {6: R[k][6:10] + L[k][8:5:-1]}
        for i in range(1, 6):
            t = ((s[i][1] - s[1][1]) / (s[6][1] - s[1][1])) ** 4
            rows[i] = ([R[k][i]] + [bm.verts.new((s[i][0] * f, s[i][1] + (y - s[6][1]) * t, endz(e, s[i][0] * f, i)))
                                    for f, y in zip(fr, top)] + [L[k][i]])
        for i in range(1, 6):
            for j in range(6):
                C[e, i, j] = bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
        C[e, 0, 0] = bm.faces.new(rows[1] + [R[k][0]])

    def sharp(a, b, v):
        edge = bm.edges.get((a, b))
        if edge and v:
            edge[cr] = v
    for k in range(K - 1):
        for i, v in S.crease.items():
            for side in (R, L):
                sharp(side[k][i], side[k + 1][i], v)
    for k, t in enumerate(st):
        for i in range(6, 9):
            for side in (R, L):
                sharp(side[k][i], side[k][i + 1], t.c)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Zone: 0 vernice, 1 sottoscocca, 2 plastica scura, poi quelle dell'auto; da 10 in su un vetro per numero
    for k in range(K - 1):
        for sd in (0, 1):
            F[k, 0, sd].material_index = F[k, 1, sd].material_index = 1
    C[0, 0, 0].material_index = C[1, 0, 0].material_index = 1
    S.paint(NS(F=F, C=C, K=K))
    for n, (keys, _) in enumerate(S.windows):
        for key in keys:
            F[key].material_index = 10 + n
    me = bpy.data.meshes.new('cage')
    bm.to_mesh(me)
    bm.free()
    for _ in range(10 + len(S.windows)):
        me.materials.append(None)
    ob = bpy.data.objects.new('cage', me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('smooth', 'SUBSURF')
    m.levels = level
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier='smooth')
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bpy.data.objects.remove(ob)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bare = bm.copy()
    under = [e for e in bm.edges if all(f.material_index == 1 for f in e.link_faces)]   # il fondo è piano: poche facce grandi
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(4), verts=list({v for e in under for v in e.verts}), edges=under)
    lc, lk = bm.loops.layers.float_color.new('Col'), bm.loops.layers.float.new('_KIND')

    def pt(fs, col, kind):
        for f in fs:
            for l in f.loops:
                l[lc] = (*col, 1)
                l[lk] = kind
    zones = {0: (WHITE, PAINT), 1: (UNDER, RUBBER), 2: (PLASTIC, RUBBER), **S.zones}
    for z, look in zones.items():
        pt([f for f in bm.faces if f.material_index == z], *look)
    for n, (_, rings) in enumerate(S.windows):
        fs = [f for f in bm.faces if f.material_index == 10 + n]
        for t, col, kind in ([] if S.far else rings):
            pt(bmesh.ops.inset_region(bm, faces=fs, thickness=t, depth=0, use_even_offset=True)['faces'], col, kind)
        pt(fs, PANE, GLASS)
    return bm, bare


class Proj:
    """Punto della carrozzeria visto lungo un raggio: per adagiarci fari, giunti, maniglie."""

    def __init__(self, S, ray, out):
        self.S, self.ray, self.out = S, ray, out

    def __call__(self, a, b, lift=0):
        org, d = self.ray(a, b)
        hit = self.S.bvh.ray_cast(org, d)[0]
        if hit is None:
            raise ValueError(f'{self.S.name}: proiezione a vuoto in {a:.2f}, {b:.2f}')
        return tuple(hit - d * lift)


def side(S, sd):
    """Fiancata: (z, y)."""
    return Proj(S, lambda z, y: (Vector((sd * 3, y, z)), Vector((-sd, 0, 0))), lambda c: (sd, 0, 0))


def above(S):
    """Dall'alto: (x, z)."""
    return Proj(S, lambda x, z: (Vector((x, 4, z)), Vector((0, -1, 0))), lambda c: (0, 1, 0))


def flat(S, e):
    """Di fronte (0) o da dietro (1): (x, y)."""
    g = 1 - 2 * e
    return Proj(S, lambda x, y: (Vector((x, y, g * 6)), Vector((0, 0, -g))), lambda c: (0, 0, g))


def around(S, e):
    """Attorno al muso (0) o alla coda (1): (metri lungo l'arco dal centro, y)."""
    g = 1 - 2 * e
    zc = S.st[-e].z - g * S.reach

    def ray(s, y):
        d = Vector((math.sin(s / S.reach), 0, g * math.cos(s / S.reach)))
        return Vector((0, y, zc)) + d * 6, -d
    return Proj(S, ray, lambda c: (c[0], 0, c[2] - zc))


def mix2(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def fine(pts, step):
    out = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, math.ceil(math.dist(a, b) / step))
        out += [mix2(a, b, i / n) for i in range(n)]
    return out + [pts[-1]]


def sheet(o, P, top, bot, col, kind, h=0.009, vs=(), e=0.012, tone=None, step=0.035, sink=0.004):
    """Lastra adagiata sulla carrozzeria tra due spezzate di pari punti, col bordo che affonda.
    tone(u, v) dà colore e tipo di una faccia (u lungo, v dal basso), o None."""
    T, B = [], []
    for a0, a1, b0, b1 in zip(top, top[1:], bot, bot[1:]):
        n = max(1, math.ceil(max(math.dist(a0, a1), math.dist(b0, b1)) / step))
        T += [mix2(a0, a1, i / n) for i in range(n)]
        B += [mix2(b0, b1, i / n) for i in range(n)]

    def ends(Q, last):
        Q = Q + [last]
        return ([Q[0], mix2(Q[0], Q[1], min(0.45, e / math.dist(Q[0], Q[1])))] + Q[1:-1]
                + [mix2(Q[-1], Q[-2], min(0.45, e / math.dist(Q[-1], Q[-2]))), Q[-1]])
    T, B = ends(T, top[-1]), ends(B, bot[-1])
    n = len(T)
    tall = math.dist(T[n // 2], B[n // 2])
    ev = min(0.3, e / tall)
    V = [0.0]
    for v in (ev, *vs, 1 - ev, 1):   # righe fitte quanto le colonne: sugli spigoli la lamiera non deve bucare la lastra
        m = max(1, math.ceil((v - V[-1]) * tall / step))
        V += [V[-1] + (v - V[-1]) * i / m for i in range(1, m + 1)]
    verts = [P(*mix2(B[j], T[j], v), -sink if i in (0, len(V) - 1) or j in (0, n - 1) else h)
             for i, v in enumerate(V) for j in range(n)]
    faces, cols, kinds = [], [], []
    for i in range(len(V) - 1):
        for j in range(n - 1):
            faces.append((i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j))
            c = tone((j + 0.5) / (n - 1), (V[i] + V[i + 1]) / 2) if tone else None
            cols.append(c[0] if c else col)
            kinds.append(c[1] if c else kind)
    o.add((verts, faces), cols, kinds, 40, P.out)


def decal(o, P, c, r, rings, n=14, p=2):
    """Pezzo tondo (p = 2) o a spigoli morbidi (p più alto) adagiato: anelli (scala, alzata, colore, tipo) dal bordo."""
    def at(i, s):
        a = 2 * PI * (i + 0.5) / n
        u, v = math.cos(a), math.sin(a)
        return (c[0] + r[0] * s * math.copysign(abs(u) ** (2 / p), u), c[1] + r[1] * s * math.copysign(abs(v) ** (2 / p), v))
    verts = [P(*at(i, s), h) for s, h, _, _ in rings for i in range(n)]
    faces = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i)
             for k in range(len(rings) - 1) for i in range(n)]
    looks = [rings[k + 1] for k in range(len(rings) - 1) for _ in range(n)] + [rings[-1]]
    faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    o.add((verts, faces), [q[2] for q in looks], [q[3] for q in looks], 40, P.out)


def seam(o, P, pts, w=0.007, col=None, kind=HARD, h=0.003, step=0.05):
    """Giunto tra due lamiere: striscia scura a filo."""
    Q = fine(pts, step)
    A, B = [], []
    for i, q in enumerate(Q):
        a, b = Q[max(i - 1, 0)], Q[min(i + 1, len(Q) - 1)]
        k = w / 2 / math.dist(a, b)
        nx, ny = -(b[1] - a[1]) * k, (b[0] - a[0]) * k
        A.append(P(q[0] + nx, q[1] + ny, h))
        B.append(P(q[0] - nx, q[1] - ny, h))
    o.add(loft([A, B], False, False, False), col or GAP, kind, 60, P.out)


def pipe(o, P, pts, r, lift, col, kind, n=5, step=0.08, foot=False):
    """Tubo che segue la carrozzeria a una certa distanza; con foot i capi scendono a toccarla."""
    Q = fine(pts, step)
    path = [P(*q, lift if not foot or 0 < i < len(Q) - 1 else 0) for i, q in enumerate(Q)]
    o.add(sweep(path, ngon(r, n)), col, kind, 50)


def alloy(o, x, z, r, wd, sd, n=26, rr=0.66, spokes=5, wide=0.05, simple=False, dark=False):
    """Ruota in lega con gomma bassa: x è la faccia esterna, sd il lato."""
    R = rr * r
    if simple:
        prof = [(0, 0.03), (R, 0.03), (0.86 * r, 0), (r, 0.04), (r, wd)]
        looks = [(RIM, HARD)] + [(TYRE, RUBBER)] * 3
    else:
        prof = [(0, 0.06), (R - 0.03, 0.06), (R - 0.02, 0.014), (R, 0.004), (0.84 * r, 0), (0.95 * r, 0.01),
                (r, 0.045), (r, wd - 0.02), (0, wd)]
        looks = [(WELL, HARD)] * 2 + [(RIM, HARD)] + [(TYRE, RUBBER)] * 5
    o.add(revolve([(p, -sd * a) for p, a in prof], n, (x, r, z)), [q[0] for q in looks for _ in range(n)],
          [q[1] for q in looks for _ in range(n)], 50)
    if simple:
        return
    tone = WELL if dark else RIM
    o.add(revolve([(0, -sd * 0.012), (0.17 * r, -sd * 0.014), (0.22 * r, -sd * 0.04)], n // 2, (x, r, z)), tone, HARD, 50)
    for i in range(spokes):
        a = 2 * PI * (i + 0.25) / spokes
        u, t = Vector((0, math.sin(a), math.cos(a))), Vector((0, math.cos(a), -math.sin(a)))
        c = Vector((x, r, z))
        v = [c + u * rho + t * s * hw + Vector((-sd * depth, 0, 0))
             for rho, hw, near in ((0.12 * r, wide * 0.5, 0.02), (R - 0.012, wide * 0.36, 0.012))
             for s in (-1, 1) for depth in (near, 0.058)]
        o.add((v, [(0, 2, 6, 4), (0, 4, 5, 1), (2, 3, 7, 6)]), tone, HARD, 30)


def wells(o, S, bm):
    """Scava i passaruota e consegna la scocca all'oggetto."""
    me = bpy.data.meshes.new('body')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('body', me)
    bpy.context.scene.collection.objects.link(ob)
    if S.wells:
        cut = Obj('cut')
        for x0, z, rc in S.wells:
            for sd in (-1, 1):
                cut.add(revolve([(0, sd * x0), (rc, sd * x0), (rc, sd * (x0 + 0.5)), (0, sd * (x0 + 0.5))], 12 if S.far else 24,
                                (0, S.r, z)), UNDER, RUBBER)
        cme = bpy.data.meshes.new('cut')
        cut.bm.to_mesh(cme)
        cob = bpy.data.objects.new('cut', cme)
        bpy.context.scene.collection.objects.link(cob)
        m = ob.modifiers.new('wells', 'BOOLEAN')
        m.object, m.operation, m.solver = cob, 'DIFFERENCE', 'EXACT'
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier='wells')
        bpy.data.objects.remove(cob)
    o.add_mesh(ob.data, 40)
    bpy.data.objects.remove(ob)


def spec(name, st, **k):
    """Dati di un veicolo. st: sezioni dal muso alla coda; face/bow: profilo e freccia in pianta di muso e coda
    (rientri per riga); roles: indici di base e cima del parabrezza, montanti, cima e base del lunotto."""
    S = NS(name=name, st=st, face=([0, 0.1, 0.045, 0.01, 0, 0.012, 0.05], [0, 0.09, 0.04, 0.01, 0, 0.01, 0.03]), bow=(0.14, 0.1),
           crease={1: 0.5, 6: 0.35}, zones={}, windows=[], axles=(), reach=0.9, ao=(0.15, 0.6, 0.22), rr=0.66, spokes=5,
           wide=0.05, dark=False, solid=[], paint=lambda P: None, extra=lambda o, S: None)
    S.__dict__.update(k)
    S.wells = [(S.half - 0.02 - S.wd - 0.04, z, S.r + 0.04) for z in S.axles]
    return S


def glazing(S, screen, sides, rear=None, post=0.028):
    """Vetri per indici di sezione: parabrezza con bordo in tinta e serigrafia, laterali con montanti scuri."""
    frit = [(0.016, WHITE, PAINT), (0.022, FRIT, RUBBER)]
    S.windows = [([(k, i, sd) for k in range(*screen) for i in (7, 8) for sd in (0, 1)], frit)]
    for n, (a, b) in enumerate(sides):
        S.windows += [([(k, 6, sd) for k in range(a, b)], [(post if n else 0.016, FRIT, RUBBER)]) for sd in (0, 1)]
    if rear:
        S.windows.append(([(k, i, sd) for k in range(*rear) for i in (7, 8) for sd in (0, 1)], frit))


def belt(S, z):
    """Quota della cintura a una data z, tra una sezione e l'altra."""
    for a, b in zip(S.st, S.st[1:]):
        if b.z <= z <= a.z:
            return a.ys + (b.ys - a.ys) * (a.z - z) / (a.z - b.z)
    return S.st[0].ys


def vehicle(S, far=False):
    S.far = far
    o = Obj(S.name + ('_far' if far else ''), ao=S.ao)
    bm, bare = skin(S, 1 if far else 2)
    if not far:
        S.bare = bare
    S.bvh = BVHTree.FromBMesh(bare)
    wells(o, S, bm)
    for _, z, _ in S.wells:
        for sd in (-1, 1):
            alloy(o, sd * (S.half - 0.02), z, S.r, S.wd, sd, 10 if far else 26, S.rr, S.spokes, S.wide, far, S.dark)
    S.extra(o, S)
    return o


def lamp(lens, led, cut=0.62, a=0.0, b=1.0):
    """Faro sottile: lente scura e, sopra, la firma luminosa a LED."""
    return lambda u, v: (led, HARD) if v > cut and a <= u <= b else (lens, GLASS)


def fittings(o, S, doors, handles, cowl, plates, rear_wiper=None, fin=None):
    """Ciò che hanno tutte: giunti delle porte, maniglie, specchi, tergicristalli, targhe, antenna."""
    if S.far:
        return
    for sd in (-1, 1):
        P = side(S, sd)
        for z, y0 in doors:
            seam(o, P, [(z, y0), (z, belt(S, z) - 0.012)])
        for z in handles:
            y = belt(S, z) - 0.085
            decal(o, P, (z, y), (0.085, 0.019), [(1, -0.003, shade(0.86), PAINT), (0.86, 0.011, shade(0.86), PAINT),
                                              (0.6, 0.013, shade(0.93), PAINT)], 12, 4)
        # specchio: guscio in tinta su un piede scuro, alla base del montante
        zm = cowl - 0.2
        p = Vector(P(zm, belt(S, zm) - 0.01))
        o.add(sweep([tuple(p + Vector((-sd * 0.02, 0, 0))), tuple(p + Vector((sd * 0.05, 0.04, 0.0)))], rect(0.014, 0.03),
                    up=(0, 0, 1)), PLASTIC, RUBBER, 50)
        g = rbox(tuple(p + Vector((sd * 0.115, 0.07, 0.01))), (0.16, 0.105, 0.075), 0.03, 2)
        o.add(g, shade(0.96), PAINT, 60)
        o.add(box(tuple(p + Vector((sd * 0.115, 0.07, -0.03))), (0.125, 0.075, 0.006), 'z'), MIRROR, GLASS)
    T = above(S)
    for x0, x1 in ((0.04, 0.5), (-0.52, -0.06)):
        pipe(o, T, [(x0, cowl + 0.035), (x1, cowl + 0.035 - (x1 - x0) * 0.1)], 0.007, 0.014, FRIT, RUBBER, 4)
    for e, y in enumerate(plates):
        wide = 0.26 - 0.08 * (1 - e)   # davanti la targa è più corta
        sheet(o, around(S, e), [(-wide, y + 0.055), (wide, y + 0.055)], [(-wide, y - 0.055), (wide, y - 0.055)], PLATE, HARD, 0.007, step=0.13,
              tone=lambda u, v: (PLASTIC, RUBBER) if min(v, 1 - v) < 0.1 or min(u, 1 - u) < 0.06 else None)
    if rear_wiper:
        x, y = rear_wiper
        pipe(o, flat(S, 1), [(x, y), (x + 0.3, y + 0.035)], 0.007, 0.014, FRIT, RUBBER, 4)
    if fin is not None:
        b = [T(sx * 0.022, fin + dz) for sx, dz in ((-1, 0.07), (1, 0.07), (1, -0.08), (-1, -0.08))]
        tip = T(0, fin - 0.07, 0.05)
        o.add((b + [tip, T(0, fin + 0.09)], [(0, 1, 5), (1, 4, 5), (4, 0, 5), (1, 2, 4), (3, 0, 4), (2, 3, 4)]), PLASTIC, RUBBER, 30)


def spoiler(o, S, z, half, deep=0.085, lamp=True):
    """Aletta sopra il lunotto, in tinta, con la terza luce di arresto."""
    T = above(S)
    rings = []
    for i in range(9):
        x = half * (i / 4 - 1)
        p = Vector(T(x, z + 0.13))
        k = 1 - 0.25 * (x / half) ** 4
        rings.append([tuple(p), (x, p.y - 0.018, z - deep * k), (x, p.y - 0.045, z - 0.005)])
    o.add(loft(rings), WHITE, PAINT, 50)
    if lamp and not S.far:
        y = rings[4][1][1]
        o.add(box((0, y - 0.016, z - deep - 0.001), (0.3, 0.014, 0.006), 'z'), TAIL, HARD)


def arches(o, S, wide=0.075, col=None):
    """Protezioni scure attorno ai passaruota."""
    for _, zw, rc in S.wells:
        y0 = S.st[len(S.st) // 2].yb + 0.07
        a0 = math.asin(min(1, (y0 - S.r) / rc))
        n = 5 if S.far else 12
        arc2 = lambda q: [(zw + q * math.cos(a0 + (PI - 2 * a0) * i / n), S.r + q * math.sin(a0 + (PI - 2 * a0) * i / n)) for i in range(n + 1)]
        for sd in (-1, 1):
            sheet(o, side(S, sd), arc2(rc + wide), arc2(rc - 0.004), col or PLASTIC, RUBBER, 0.012, step=9, e=0.014, sink=0.002)


def both(o, P, top, bot, col, kind, h=0.009, vs=(), **k):
    """La stessa lastra a destra e a sinistra."""
    for sd in (-1, 1):
        sheet(o, P, [(sd * a, b) for a, b in top], [(sd * a, b) for a, b in bot], col, kind, h, vs, **k)


def car_city():
    """Citycar: corta e alta, muso tondo, fari sottili che girano sul fianco."""
    def paint(P):
        for j in range(6):
            P.C[0, 1, j].material_index = P.C[1, 1, j].material_index = 2
        for j in range(1, 5):
            P.C[0, 2, j].material_index = 2

    def extra(o, S):
        N, B, n = around(S, 0), around(S, 1), 8 if S.far else 16
        for sd in (-1, 1):   # occhi tondi con l'anello di luce
            decal(o, N, (sd * 0.56, 0.745), (0.13, 0.072), [(1, -0.003, PLASTIC, RUBBER), (0.94, 0.009, PLASTIC, RUBBER), (0.8, 0.011, LED, HARD),
                                                           (0.62, 0.011, LENS, GLASS), (0.3, 0.014, LAMP, GLASS)], n, 3)
        both(o, B, [(0.54, 1.05), (0.82, 1.05)], [(0.54, 0.89), (0.82, 0.91)], TAIL, HARD, 0.009, (0.28, 0.72),
             tone=lambda u, v: (TAILLIT, HARD) if 0.28 < v < 0.72 and 0.15 < u < 0.85 else None, step=0.13 if S.far else 0.035)
        if S.far:
            return
        sheet(o, N, [(-0.37, 0.77), (0.37, 0.77)], [(-0.37, 0.745), (0.37, 0.745)], PLASTIC, RUBBER, 0.004, e=0.006)
        both(o, N, [(0.58, 0.5), (0.7, 0.52)], [(0.58, 0.42), (0.7, 0.44)], PLASTIC, RUBBER, 0.006, (0.3, 0.7),
             tone=lambda u, v: (LED, HARD) if 0.3 < v < 0.7 and 0.25 < u < 0.75 else None)
        spoiler(o, S, S.st[7].z, 0.5)
        seam(o, above(S), [(-0.62, 1.12), (-0.54, 1.52), (0, 1.63), (0.54, 1.52), (0.62, 1.12)])
        fittings(o, S, [(0.8, 0.3), (-0.3, 0.28), (-0.93, 0.56)], [-0.15, -0.78], S.st[3].z, (0.58, 0.72), (-0.12, 1.2), -1.1)
    S = spec('car_city', [
        station(1.80, 0.62, 0.31, 0.84, 0.88), station(1.62, 0.79, 0.25, 0.93, 0.98), station(1.36, 0.82, 0.24, 0.99, 1.04),
        station(1.05, 0.82, 0.24, 1.03, 1.07, e=0.86, c=0.5), station(0.36, 0.82, 0.24, 1.04, 1.55, 0.60, c=0.3),
        station(-0.3, 0.82, 0.24, 1.05, 1.58, 0.61), station(-0.98, 0.82, 0.24, 1.07, 1.56, 0.60),
        station(-1.42, 0.82, 0.25, 1.09, 1.5, 0.57, c=0.3), station(-1.70, 0.80, 0.27, 1.09, 1.13, e=0.8, c=0.4),
        station(-1.80, 0.66, 0.33, 1.0, 1.03)],
        half=0.82, r=0.30, wd=0.185, axles=(1.18, -1.22), bow=(0.18, 0.11), paint=paint, extra=extra)
    glazing(S, (3, 4), [(3, 5), (5, 6)], (7, 8))
    return S


def car_suv():
    """Crossover compatto: cintura alta, ruote grandi, protezioni scure, barre sul tetto, luci su due piani."""
    def paint(P):
        for k in range(P.K - 1):
            for sd in (0, 1):
                P.F[k, 2, sd].material_index = 2
        for e in (0, 1):
            for j in range(6):
                P.C[e, 1, j].material_index = P.C[e, 2, j].material_index = 2

    def extra(o, S):
        N, B, step = around(S, 0), around(S, 1), 0.13 if S.far else 0.035
        both(o, N, [(0.24, 0.94), (0.55, 0.95), (0.82, 0.985)], [(0.24, 0.905), (0.55, 0.905), (0.82, 0.93)], LED, HARD, 0.006, step=step, e=0.008)
        both(o, B, [(0.4, 1.22), (0.84, 1.22)], [(0.4, 1.14), (0.84, 1.09)], TAIL, HARD, 0.008, (0.5,),
             tone=lambda u, v: (TAILLIT, HARD) if v > 0.5 else None, step=step)
        arches(o, S)
        if S.far:
            return
        sheet(o, N, [(-0.21, 0.937), (0.21, 0.937)], [(-0.21, 0.907), (0.21, 0.907)], PLASTIC, RUBBER, 0.004, e=0.006)
        for sd in (-1, 1):
            decal(o, N, (sd * 0.62, 0.76), (0.1, 0.06), [(1, -0.003, PLASTIC, RUBBER), (0.88, 0.01, PLASTIC, RUBBER), (0.7, 0.012, LENS, GLASS),
                                                       (0.3, 0.014, LAMP, GLASS)], 12, 4)
        sheet(o, N, [(-0.3, 0.52), (0.3, 0.52)], [(-0.26, 0.42), (0.26, 0.42)], RIM, HARD, 0.006)   # piastra sotto il muso
        sheet(o, B, [(-0.3, 0.56), (0.3, 0.56)], [(-0.26, 0.46), (0.26, 0.46)], RIM, HARD, 0.006)
        spoiler(o, S, S.st[7].z, 0.52)
        T = above(S)
        seam(o, T, [(-0.66, 0.92), (-0.58, 1.72), (0, 1.84), (0.58, 1.72), (0.66, 0.92)])
        for sd in (-1, 1):
            pipe(o, T, [(sd * 0.56, 0.0), (sd * 0.56, -1.55)], 0.016, 0.045, RIM, HARD, 6, 0.3, True)
        fittings(o, S, [(0.7, 0.36), (-0.42, 0.34), (-1.0, 0.66)], [-0.27, -0.85], S.st[3].z, (0.66, 0.84), (-0.12, 1.24), -1.35)
    S = spec('car_suv', [
        station(2.07, 0.68, 0.37, 0.98, 1.01), station(1.86, 0.86, 0.29, 1.05, 1.09), station(1.24, 0.90, 0.27, 1.09, 1.13),
        station(0.86, 0.90, 0.27, 1.12, 1.16, e=0.86, c=0.5), station(0.12, 0.90, 0.27, 1.14, 1.60, 0.65, c=0.3),
        station(-0.5, 0.90, 0.27, 1.15, 1.62, 0.66), station(-1.15, 0.90, 0.27, 1.17, 1.60, 0.64),
        station(-1.68, 0.90, 0.28, 1.19, 1.54, 0.60, c=0.3), station(-1.98, 0.88, 0.31, 1.19, 1.23, e=0.8, c=0.4),
        station(-2.07, 0.72, 0.4, 1.1, 1.13)],
        half=0.90, r=0.355, wd=0.215, axles=(1.24, -1.3), bow=(0.13, 0.1), rr=0.68, wide=0.07, paint=paint, extra=extra,
        face=([0, 0.09, 0.03, 0, 0, 0.01, 0.045], [0, 0.09, 0.04, 0.01, 0, 0.01, 0.03]))
    glazing(S, (3, 4), [(3, 5), (5, 6), (6, 7)], (7, 8))
    return S


def car_estate():
    """Cinque porte lunga e tesa: fari uniti da una lama, fanali a fascia, barre a filo del tetto."""
    def paint(P):
        for j in range(6):
            P.C[0, 1, j].material_index = P.C[1, 1, j].material_index = 2
        for j in range(1, 5):
            P.C[0, 2, j].material_index = 2

    def extra(o, S):
        N, B, step = around(S, 0), around(S, 1), 0.13 if S.far else 0.035
        both(o, N, [(0.24, 0.805), (0.55, 0.83), (0.86, 0.9)], [(0.24, 0.745), (0.55, 0.75), (0.86, 0.815)], LENS, GLASS, 0.008, (0.72,),
             tone=lamp(LENS, LED, 0.72), step=step)
        sheet(o, B, [(-0.86, 1.045), (-0.4, 1.06), (0.4, 1.06), (0.86, 1.045)], [(-0.86, 0.955), (-0.4, 1.0), (0.4, 1.0), (0.86, 0.955)],
              TAIL, HARD, 0.008, (0.5,), tone=lambda u, v: (TAILLIT, HARD) if v > 0.5 else None, step=step)
        if S.far:
            return
        sheet(o, N, [(-0.24, 0.8), (0.24, 0.8)], [(-0.24, 0.75), (0.24, 0.75)], PLASTIC, RUBBER, 0.004, (0.4, 0.6),
              tone=lambda u, v: (RIM, HARD) if 0.4 < v < 0.6 else None, e=0.006)
        spoiler(o, S, S.st[7].z, 0.5, 0.1)
        T = above(S)
        seam(o, T, [(-0.68, 0.95), (-0.6, 1.85), (0, 1.99), (0.6, 1.85), (0.68, 0.95)])
        for sd in (-1, 1):
            pipe(o, T, [(sd * 0.54, -0.1), (sd * 0.54, -1.7)], 0.013, 0.022, RIM, HARD, 6, 0.3, True)
        fittings(o, S, [(0.78, 0.3), (-0.52, 0.28), (-1.02, 0.6)], [-0.36, -0.88], S.st[3].z, (0.5, 0.78), (-0.12, 1.1), -1.5)
    S = spec('car_estate', [
        station(2.225, 0.66, 0.31, 0.77, 0.80), station(1.98, 0.85, 0.25, 0.85, 0.89), station(1.33, 0.90, 0.24, 0.93, 0.97),
        station(0.9, 0.90, 0.24, 0.965, 1.0, e=0.86, c=0.5), station(0.0, 0.90, 0.24, 0.98, 1.43, 0.63, c=0.3),
        station(-0.6, 0.90, 0.24, 0.99, 1.455, 0.64), station(-1.25, 0.90, 0.24, 1.0, 1.445, 0.63),
        station(-1.86, 0.90, 0.25, 1.02, 1.385, 0.59, c=0.3), station(-2.14, 0.87, 0.27, 1.03, 1.065, e=0.8, c=0.4),
        station(-2.225, 0.70, 0.34, 0.98, 1.0)],
        half=0.90, r=0.33, wd=0.2, axles=(1.33, -1.32), bow=(0.16, 0.1), rr=0.69, spokes=10, wide=0.036, paint=paint, extra=extra)
    glazing(S, (3, 4), [(3, 5), (5, 6), (6, 7)], (7, 8))
    return S


def car_van():
    """Furgone da consegne: muso corto e inclinato, grande parabrezza, vano alto, paraurti di plastica grezza."""
    def paint(P):
        for k in range(P.K - 1):
            for sd in (0, 1):
                P.F[k, 2, sd].material_index = 2
        for e in (0, 1):
            for j in range(6):
                P.C[e, 1, j].material_index = P.C[e, 2, j].material_index = 2

    def extra(o, S):
        N, R, step = around(S, 0), flat(S, 1), 0.13 if S.far else 0.035
        both(o, N, [(0.46, 1.0), (0.66, 1.03), (0.88, 1.1)], [(0.46, 0.87), (0.66, 0.87), (0.88, 0.93)], LENS, GLASS, 0.008, (0.7,),
             tone=lamp(LENS, LED, 0.7), step=step)
        both(o, R, [(0.66, 1.55), (0.8, 1.55)], [(0.66, 0.98), (0.8, 0.98)], TAIL, HARD, 0.01, (0.35, 0.75),
             tone=lambda u, v: (TAILLIT, HARD) if 0.35 < v < 0.75 else None, step=0.3)
        if S.far:
            return
        sheet(o, N, [(-0.42, 0.99), (0.42, 0.99)], [(-0.42, 0.88), (0.42, 0.88)], PLASTIC, RUBBER, 0.004, (0.33, 0.45, 0.6, 0.72),
              tone=lambda u, v: (FRIT, RUBBER) if 0.33 < v < 0.45 or 0.6 < v < 0.72 else None, e=0.008)
        T = above(S)
        seam(o, T, [(-0.72, 1.62), (-0.62, 2.0), (0, 2.12), (0.62, 2.0), (0.72, 1.62)])
        seam(o, R, [(0, 0.5), (0, 1.86)])
        for x in (-0.08, 0.08):
            decal(o, R, (x, 1.0), (0.02, 0.08), [(1, -0.003, PLASTIC, RUBBER), (0.8, 0.012, PLASTIC, RUBBER)], 8, 4)
        for sd in (-1, 1):
            P = side(S, sd)
            seam(o, P, [(-1.12, 1.02), (-2.2, 1.02)], 0.03, PLASTIC, RUBBER, 0.006)   # guida della porta scorrevole
            seam(o, P, [(0.2, 1.84), (-0.9, 1.84), (-0.9, 0.4)])
            seam(o, P, [(1.5, 0.62), (-2.15, 0.62)], 0.07, PLASTIC, RUBBER, 0.008)    # fascia paracolpi
        fittings(o, S, [(1.02, 0.66), (0.2, 0.34)], [0.33, -0.76], S.st[2].z, (0.66, 0.66))
    S = spec('car_van', [
        station(2.30, 0.70, 0.34, 0.90, 0.94), station(2.10, 0.88, 0.27, 1.0, 1.05),
        station(1.55, 0.94, 0.26, 1.12, 1.17, e=0.88, c=0.5), station(0.85, 0.94, 0.26, 1.14, 1.93, 0.80, c=0.3, rail=0.09),
        station(0.2, 0.94, 0.26, 1.14, 1.97, 0.82, rail=0.09), station(-0.9, 0.94, 0.26, 1.14, 1.98, 0.82, rail=0.09),
        station(-1.9, 0.94, 0.26, 1.14, 1.97, 0.82, rail=0.09), station(-2.3, 0.93, 0.3, 1.14, 1.95, 0.81, rail=0.09)],
        half=0.94, r=0.335, wd=0.21, axles=(1.42, -1.55), bow=(0.14, 0.03), rr=0.62, spokes=6, wide=0.09, paint=paint, extra=extra,
        face=([0, 0.1, 0.04, 0.005, 0, 0.012, 0.05], [0, 0.07, 0.03, 0, 0, 0, 0]), crease={1: 0.5, 6: 0.3, 7: 0.55})
    glazing(S, (2, 3), [(2, 4)])
    return S


def car_mini():
    """Piccola elettrica da città: due posti, niente cofano, ruote agli angoli, occhi tondi davanti e dietro."""
    def paint(P):
        for e in (0, 1):
            for j in range(6):
                P.C[e, 1, j].material_index = 2
        for k in range(P.K - 1):
            for sd in (0, 1):
                P.F[k, 2, sd].material_index = 2

    def extra(o, S):
        n = 8 if S.far else 14
        for e, look in ((0, [(1, -0.003, PLASTIC, RUBBER), (0.9, 0.009, PLASTIC, RUBBER), (0.74, 0.011, LED, HARD), (0.52, 0.011, LENS, GLASS),
                             (0.25, 0.014, LAMP, GLASS)]),
                        (1, [(1, -0.003, PLASTIC, RUBBER), (0.9, 0.009, PLASTIC, RUBBER), (0.74, 0.011, TAILLIT, HARD), (0.52, 0.011, TAIL, HARD),
                             (0.25, 0.014, TAIL, HARD)])):
            for sd in (-1, 1):
                decal(o, around(S, e), (sd * 0.4, 0.74), (0.075, 0.075), look, n)
        if S.far:
            return
        sheet(o, around(S, 0), [(-0.22, 0.765), (0.22, 0.765)], [(-0.22, 0.715), (0.22, 0.715)], PLASTIC, RUBBER, 0.004, e=0.006)
        fittings(o, S, [(0.55, 0.62), (-0.42, 0.62)], [-0.28], S.st[1].z, (0.56, 0.56))
    S = spec('car_mini', [
        station(1.25, 0.5, 0.34, 0.88, 0.92), station(1.03, 0.68, 0.27, 0.96, 1.0, e=0.86, c=0.5),
        station(0.42, 0.7, 0.26, 0.98, 1.5, 0.52, c=0.3), station(-0.1, 0.7, 0.26, 0.98, 1.535, 0.53),
        station(-0.62, 0.7, 0.26, 0.98, 1.5, 0.52, c=0.3), station(-1.03, 0.68, 0.27, 0.96, 1.0, e=0.86, c=0.5),
        station(-1.25, 0.5, 0.34, 0.88, 0.92)],
        half=0.7, r=0.27, wd=0.16, axles=(0.8, -0.8), bow=(0.1, 0.1), reach=0.6, rr=0.62, spokes=4, wide=0.075, paint=paint, extra=extra,
        face=([0, 0.08, 0.035, 0.005, 0, 0.012, 0.05], [0, 0.08, 0.035, 0.005, 0, 0.012, 0.05]))
    glazing(S, (1, 2), [(1, 3), (3, 5)], (4, 5))
    return S


def ape():
    """Il tre ruote da carico, tenuto bene: cabina tonda, faro sul muso, cassone con le sponde."""
    def extra(o, S):
        N, R = flat(S, 0), flat(S, 1)
        decal(o, N, (0, 0.72), (0.078, 0.078), [(1, -0.003, PLASTIC, RUBBER), (0.86, 0.014, PLASTIC, RUBBER), (0.7, 0.018, LAMP, GLASS),
                                              (0.3, 0.026, LED, GLASS)], 14)
        for sd in (-1, 1):
            decal(o, N, (sd * 0.2, 0.74), (0.03, 0.022), [(1, -0.002, AMBER, HARD), (0.6, 0.008, AMBER, HARD)], 8)
            P = side(S, sd)
            seam(o, P, [(0.72, 0.5), (0.72, 0.97)])
            seam(o, P, [(0.2, 0.36), (0.2, 1.42)])
            decal(o, P, (0.3, 0.9), (0.05, 0.016), [(1, -0.003, PLASTIC, RUBBER), (0.8, 0.01, PLASTIC, RUBBER)], 8, 4)
            p = Vector(P(0.86, 1.02))
            o.add(tube(tuple(p), tuple(p + Vector((sd * 0.1, 0.08, 0))), 0.008, 4), PLASTIC, RUBBER, 90)
            o.add(rbox(tuple(p + Vector((sd * 0.12, 0.12, 0))), (0.09, 0.13, 0.035), 0.014), PLASTIC, RUBBER, 60)
            # ruote posteriori, paraspruzzi, fanalini
            wheel(o, sd * 0.6, -0.6, 0.2, 0.11, sd, 24, True)
            o.add(box((sd * 0.535, 0.33, -0.86), (0.15, 0.24, 0.012)), BLACK, RUBBER)
            o.add(rbox((sd * 0.5, 0.495, -1.262), (0.12, 0.07, 0.03), 0.01), TAIL, HARD)
        pipe(o, N, [(-0.04, 1.045), (0.26, 1.075)], 0.006, 0.012, FRIT, RUBBER, 4)
        sheet(o, R, [(-0.3, 1.4), (0.3, 1.4)], [(-0.3, 1.1), (0.3, 1.1)], PANE, GLASS, 0.006, tone=lambda u, v: (FRIT, RUBBER) if min(u, 1 - u) < 0.06 or min(v, 1 - v) < 0.1 else None, e=0.02, step=0.06)
        # ruota anteriore con parafango e forcella
        wheel(o, 0, 0.98, 0.2, 0.09, n=24, sym=True)
        guard = [[(x, 0.2 + (0.232 - 0.02 * abs(x) / 0.07) * math.sin(math.radians(a)), 0.98 + (0.232 - 0.02 * abs(x) / 0.07) * math.cos(math.radians(a)))
                  for x in (-0.07, -0.045, 0, 0.045, 0.07)] for a in range(8, 180, 14)]
        o.add(loft(guard, False, False, False), WHITE, PAINT, 50, lambda c: (c[0] * 0.3, c[1] - 0.2, c[2] - 0.98))
        o.add(sweep([(0.075, 0.2, 0.98), (0.075, 0.42, 0.95), (0.04, 0.56, 0.93)], ngon(0.018, 5)), DARK, HARD, 70)
        # cassone: vasca aperta con sponde, pannelli impressi
        x, z0, z1 = 0.618, -1.263, 0.09
        t = 0.028
        ring = lambda a, b, y: [(-a, y, b[0]), (a, y, b[0]), (a, y, b[1]), (-a, y, b[1])]
        o.add(loft([ring(x, (z0, z1), 0.54), ring(x, (z0, z1), 0.9), ring(x - t, (z0 + t, z1 - t), 0.9),
                    ring(x - t, (z0 + t, z1 - t), 0.6)]), WHITE, PAINT, 30)
        o.add(sweep([(-x, 0.885, z0), (x, 0.885, z0), (x, 0.885, z1), (-x, 0.885, z1)], rect(0.012, 0.015), up=(0, 1, 0),
                    closed=True), shade(0.96), PAINT, 30)
        for sd in (-1, 1):
            for z in (-1.2, -0.76, -0.33, 0.03):
                o.add(box((sd * (x + 0.006), 0.71, z), (0.012, 0.32, 0.045), 'xXzZ'), shade(0.96), PAINT)
        for xx in (-0.55, 0, 0.55):
            o.add(box((xx, 0.71, z0 - 0.006), (0.045, 0.32, 0.012), 'xXzZ'), shade(0.96), PAINT)
        o.add(box((0, 0.4, -0.52), (0.62, 0.3, 1.26)), UNDER, RUBBER)
        o.add(box((0, 0.44, -1.155), (0.3, 0.09, 0.012)), PLATE, HARD)
    S = spec('ape', [
        station(1.16, 0.27, 0.52, 0.80, 0.86, sh=0.03), station(1.0, 0.42, 0.46, 0.97, 1.02, sh=0.035, e=0.82, c=0.4),
        station(0.7, 0.5, 0.3, 1.0, 1.5, 0.43, sh=0.04, c=0.3), station(0.4, 0.5, 0.3, 1.0, 1.55, 0.44, sh=0.04),
        station(0.12, 0.5, 0.3, 1.0, 1.53, 0.43, sh=0.04)],
        half=0.5, r=0.2, wd=0.11, bow=(0.05, 0.0), ao=(0.2, 0.7, 0.2), extra=extra, zones={1: (shade(0.8), PAINT)},
        face=([0, 0.05, 0.03, 0.01, 0, 0.01, 0.04], [0] * 7))
    glazing(S, (1, 2), [(1, 3)], post=0.022)
    return vehicle(S), S


def trolley():
    o = Obj('trolley')
    wire, grip, cast = lin('9a9da0'), lin('7a2e2a'), lin('2a2b2d')

    def P(u, v, t):
        """Punto del cesto: u lato (−1..1), v dietro→davanti, t fondo→bordo."""
        k = lambda a, b, c, d: (a + (b - a) * v) + ((c + (d - c) * v) - (a + (b - a) * v)) * t
        return (u * k(0.215, 0.16, 0.268, 0.21), k(0.46, 0.5, 0.92, 0.88), k(-0.3, 0.4, -0.36, 0.475))

    def loop(t, r, n):
        o.add(sweep([P(-1, 0, t), P(1, 0, t), P(1, 1, t), P(-1, 1, t)], ngon(r, n, PI / n), up=(0, 1, 0), closed=True),
              wire, HARD, 100)
    loop(1, 0.011, 4)
    loop(0, 0.007, 4)
    for t in (0.26, 0.52, 0.77):
        loop(t, 0.004, 3)
    for i in range(12):
        v = 0.04 + 0.92 * i / 11
        for u in (-1, 1):
            o.add(tube(P(u, v, 0), P(u, v, 1), 0.004), wire, HARD, 100)
    for i in range(7):
        u = -0.78 + 1.56 * i / 6
        o.add(tube(P(u, 1, 0), P(u, 1, 1), 0.004), wire, HARD, 100)
        o.add(tube(P(u, 0, 0), P(u, 0, 1), 0.004), wire, HARD, 100)
        o.add(tube(P(u, 0, 0), P(u, 1, 0), 0.004), wire, HARD, 100)
    for v in (0.2, 0.4, 0.6, 0.8):
        o.add(tube(P(-1, v, 0), P(1, v, 0), 0.004), wire, HARD, 100)
    # telaio, maniglia, seggiolino
    for sd in (-1, 1):
        o.add(sweep([(sd * 0.185, 0.14, 0.37), (sd * 0.255, 0.14, -0.4), (sd * 0.272, 0.6, -0.435),
                     (sd * 0.272, 1.0, -0.455)], ngon(0.013, 5)), wire, HARD, 100)
        o.add(sweep([(sd * 0.235, 0.14, -0.16), (sd * 0.17, 0.49, 0.3)], ngon(0.011, 4)), wire, HARD, 100)
    o.add(tube((-0.185, 0.14, 0.37), (0.185, 0.14, 0.37), 0.011, 4), wire, HARD, 100)
    o.add(tube((-0.255, 0.14, -0.4), (0.255, 0.14, -0.4), 0.011, 4), wire, HARD, 100)
    o.add(sweep([(-0.2, 1.0, -0.455), (0.2, 1.0, -0.455)], ngon(0.02, 8)), grip, RUBBER, 60)
    o.add(tube((-0.272, 1.0, -0.455), (0.272, 1.0, -0.455), 0.012, 5), wire, HARD, 100)
    o.add(box((0, 0.69, -0.325), (0.4, 0.2, 0.012)), grip, HARD)
    for x, z in ((0.185, 0.37), (0.255, -0.4)):
        for sd in (-1, 1):
            o.add(revolve([(0, -0.013), (0.05, -0.013), (0.05, 0.013), (0, 0.013)], 8, (sd * x, 0.05, z - 0.02)),
                  cast, RUBBER, 50)
            o.add(box((sd * x, 0.09, z - 0.01), (0.04, 0.09, 0.035)), DARK, HARD)
    return o, None


def bin_():
    o = Obj('bin', ao=(0.2, 0.9, 0.18))

    def ring(hx, hz, y, c=0.07):
        return [(hx - c, y, -hz), (hx, y, -hz + c), (hx, y, hz - c), (hx - c, y, hz), (-hx + c, y, hz),
                (-hx, y, hz - c), (-hx, y, -hz + c), (-hx + c, y, -hz)]
    o.add(loft([ring(0.5, 0.37, 0.2), ring(0.6, 0.48, 1.0), ring(0.625, 0.505, 1.01), ring(0.625, 0.505, 1.075)]),
          WHITE, PAINT, 50)
    # nervature sui lati lunghi
    for sd in (-1, 1):
        for x in (-0.36, -0.12, 0.12, 0.36):
            q = lambda y, hz, d: [(x - 0.035, y, sd * (hz - 0.02)), (x + 0.035, y, sd * (hz - 0.02)),
                                  (x + 0.022, y, sd * (hz + d)), (x - 0.022, y, sd * (hz + d))]
            o.add(loft([q(0.26, 0.378, 0.02), q(0.97, 0.476, 0.026)]), shade(0.94), PAINT, 30)
        # perno laterale e rinforzo
        o.add(revolve([(0.035, sd * 0.6), (0.035, sd * 0.685), (0, sd * 0.685)], 8, (0, 0.93, 0)), STEEL, HARD, 50)
        o.add(box((sd * 0.6, 0.86, 0), (0.05, 0.22, 0.2)), shade(0.94), PAINT)
    # coperchio bombato
    prof = [(-0.515, 0), (-0.47, 0.14), (-0.25, 0.26), (0.05, 0.28), (0.33, 0.18), (0.52, 0.05), (0.535, 0)]
    o.add(loft([[(x, 1.07 + h * k, z) for z, h in prof] for x, k in
                ((-0.655, 0.5), (-0.6, 0.86), (0, 1), (0.6, 0.86), (0.655, 0.5))]), shade(0.96), PAINT, 50)
    o.add(sweep([(-0.3, 1.1, 0.5), (-0.3, 1.095, 0.545), (0.3, 1.095, 0.545), (0.3, 1.1, 0.5)], ngon(0.012, 4),
                up=(0, 1, 0)), STEEL, HARD, 50)
    for x in (-0.42, 0.42):
        for z in (-0.3, 0.3):
            o.add(revolve([(0, -0.025), (0.1, -0.025), (0.1, 0.025), (0, 0.025)], 10, (x, 0.1, z)), BLACK, RUBBER, 50)
            o.add(box((x, 0.165, z), (0.075, 0.09, 0.05)), STEEL, HARD)
    return o, None


def bike():
    o = Obj('bike')
    saddle, basket, metal = lin('2a221d'), lin('6d5a3c'), lin('8d9094')
    R = 0.34
    for zc in (-0.525, 0.525):
        prof = [(0.3, -0.011), (0.322, -0.018), (R, 0), (0.322, 0.018), (0.3, 0.011), (0.3, -0.011)]
        n = 18
        o.add(revolve(prof, n, (0, R, zc)), [metal] * n + [TYRE] * (2 * n) + [metal] * (2 * n),
              [HARD] * n + [RUBBER] * (2 * n) + [HARD] * (2 * n), 70)
        o.add(revolve([(0, -0.04), (0.02, -0.04), (0.02, 0.04), (0, 0.04)], 6, (0, R, zc)), metal, HARD, 50)
        for i in range(12):  # raggi
            a, sd = 2 * PI * i / 12, 1 if i % 2 else -1
            b = a + sd * 0.5
            o.add(tube((sd * 0.03, R + 0.02 * math.sin(b), zc + 0.02 * math.cos(b)),
                       (0, R + 0.3 * math.sin(a), zc + 0.3 * math.cos(a)), 0.003), metal, HARD, 100)
    fr = lambda path, r, n=5: o.add(sweep(path, ngon(r, n)), WHITE, PAINT, 100)
    fr([(0, 0.7, 0.385), (0, 0.88, 0.33)], 0.02, 6)  # canotto di sterzo
    fr([(0, 0.72, 0.375), (0, 0.28, -0.1)], 0.017)  # tubo obliquo
    fr([(0, 0.81, 0.35), (0, 0.6, 0.16), (0, 0.46, -0.164)], 0.015)  # tubo ribassato
    fr([(0, 0.28, -0.1), (0, 0.78, -0.277)], 0.016)  # piantone
    o.add(sweep([(0, 0.76, -0.27), (0, 0.9, -0.32)], ngon(0.011, 5)), metal, HARD, 100)
    o.add(sweep([(-0.05, 0.28, -0.1), (0.05, 0.28, -0.1)], ngon(0.024, 6)), WHITE, PAINT, 60)
    for sd in (-1, 1):
        fr([(sd * 0.03, 0.28, -0.12), (sd * 0.055, R, -0.525)], 0.009, 4)
        fr([(sd * 0.02, 0.75, -0.265), (sd * 0.055, R, -0.525)], 0.008, 4)
        fr([(sd * 0.035, 0.7, 0.385), (sd * 0.05, 0.44, 0.49), (sd * 0.05, R, 0.525)], 0.011, 4)
        o.add(sweep([(sd * 0.262, 1.032, 0.12), (sd * 0.255, 1.03, 0.2)], ngon(0.016, 6)), saddle, RUBBER, 60)
        # portapacchi
        o.add(tube((sd * 0.065, 0.725, -0.74), (sd * 0.058, 0.36, -0.535), 0.005), DARK, HARD, 100)
        o.add(tube((sd * 0.065, 0.725, -0.34), (sd * 0.02, 0.7, -0.25), 0.005), DARK, HARD, 100)
    o.add(sweep([(0, 0.86, 0.336), (0, 1.0, 0.3)], ngon(0.012, 5)), metal, HARD, 100)  # attacco manubrio
    o.add(sweep([(-0.258, 1.03, 0.17), (-0.23, 1.025, 0.25), (-0.1, 1.005, 0.305), (0.1, 1.005, 0.305),
                 (0.23, 1.025, 0.25), (0.258, 1.03, 0.17)], ngon(0.011, 5), up=(0, 1, 0)), metal, HARD, 100)
    o.add(sweep([(-0.065, 0.725, -0.34), (0.065, 0.725, -0.34), (0.065, 0.725, -0.82), (-0.065, 0.725, -0.82)],
                ngon(0.006, 4, PI / 4), up=(0, 1, 0), closed=True), DARK, HARD, 100)
    o.add(tube((0, 0.725, -0.34), (0, 0.725, -0.82), 0.005), DARK, HARD, 100)
    # parafanghi
    mg = rect(0.003, 0.028)
    o.add(sweep(arc(R, -0.525, 0.357, 15, 192, 9), mg, up=(1, 0, 0)), metal, HARD, 60)
    o.add(sweep(arc(R, 0.525, 0.357, 28, 168, 8), mg, up=(1, 0, 0)), metal, HARD, 60)
    # sella
    sec = lambda z, hw, y0, y1: [(hw, y0, z), (hw, y0 + 0.6 * (y1 - y0), z), (hw * 0.55, y1, z), (-hw * 0.55, y1, z),
                                 (-hw, y0 + 0.6 * (y1 - y0), z), (-hw, y0, z)]
    o.add(loft([sec(-0.45, 0.06, 0.9, 0.93), sec(-0.42, 0.105, 0.895, 0.94), sec(-0.3, 0.075, 0.89, 0.93),
                sec(-0.17, 0.022, 0.895, 0.925)]), saddle, RUBBER, 60)
    # cestino
    rg = lambda hx, z0, z1, y: [(-hx, y, z0), (hx, y, z0), (hx, y, z1), (-hx, y, z1)]
    o.add(loft([rg(0.12, 0.4, 0.56, 0.8), rg(0.16, 0.37, 0.6, 1.0), rg(0.148, 0.382, 0.588, 1.0),
                rg(0.11, 0.41, 0.55, 0.815)]), basket, WOOD, 30)
    o.add(tube((0, 0.82, 0.4), (0, 0.74, 0.38), 0.006), DARK, HARD, 100)
    # fanale, cavalletto, guarnitura, carter
    o.add(revolve([(0, 0.06), (0.036, 0.055), (0.04, 0.04), (0.02, 0), (0, 0)], 8, (0, 0.7, 0.4), 'z'),
          [LAMP] * 8 + [metal] * 24, [GLASS] * 8 + [HARD] * 24, 50)
    o.add(sweep([(-0.03, 0.3, -0.3), (-0.17, 0.006, -0.37)], ngon(0.008, 4)), DARK, HARD, 100)
    o.add(revolve([(0, -0.004), (0.085, -0.004), (0.085, 0.004), (0, 0.004)], 10, (0.045, 0.28, -0.1)), DARK, HARD, 50)
    for sd, dy, dz in ((1, -0.09, 0.14), (-1, 0.09, -0.14)):
        o.add(sweep([(sd * 0.062, 0.28, -0.1), (sd * 0.062, 0.28 + dy, -0.1 + dz)], rect(0.006, 0.011)), DARK, HARD, 30)
        o.add(box((sd * 0.115, 0.28 + dy, -0.1 + dz), (0.09, 0.018, 0.06)), BLACK, RUBBER)
    o.add(rbox((0.052, 0.335, -0.3), (0.008, 0.1, 0.52), 0.003), WHITE, PAINT)
    o.add(box((0, 0.6, -0.887), (0.04, 0.03, 0.012)), TAIL, HARD)
    return o, None


def scooter():
    o = Obj('scooter', ao=(0.2, 0.7, 0.15))
    seat = lin('1e1e20')
    wheel(o, 0, 0.62, 0.205, 0.095, n=14, sym=True)
    wheel(o, 0, -0.6, 0.205, 0.1, n=14, sym=True)
    # carena posteriore
    def sec(z, hw, y0, y1):
        h = y1 - y0
        return [(0.6 * hw, y0, z), (hw, y0 + 0.3 * h, z), (hw, y0 + 0.72 * h, z), (0.62 * hw, y1, z),
                (-0.62 * hw, y1, z), (-hw, y0 + 0.72 * h, z), (-hw, y0 + 0.3 * h, z), (-0.6 * hw, y0, z)]
    o.add(loft([sec(-0.865, 0.05, 0.6, 0.69), sec(-0.8, 0.11, 0.53, 0.73), sec(-0.6, 0.165, 0.46, 0.755),
                sec(-0.35, 0.18, 0.44, 0.75), sec(-0.14, 0.175, 0.3, 0.74), sec(-0.02, 0.15, 0.27, 0.62),
                sec(0.04, 0.12, 0.27, 0.4)]), WHITE, PAINT, 60)
    sd6 = lambda z, hw, y0, y1: [(hw, y0, z), (hw, y0 + 0.55 * (y1 - y0), z), (0.6 * hw, y1, z), (-0.6 * hw, y1, z),
                                 (-hw, y0 + 0.55 * (y1 - y0), z), (-hw, y0, z)]
    o.add(loft([sd6(-0.74, 0.09, 0.73, 0.8), sd6(-0.62, 0.15, 0.74, 0.835), sd6(-0.36, 0.155, 0.74, 0.815),
                sd6(-0.14, 0.13, 0.73, 0.795), sd6(-0.02, 0.07, 0.68, 0.75)]), seat, RUBBER, 60)
    # pedana e pancia
    o.add(rbox((0, 0.29, 0.19), (0.38, 0.06, 0.42), 0.02), WHITE, PAINT, 50)
    o.add(box((0, 0.322, 0.18), (0.3, 0.004, 0.3)), BLACK, RUBBER)
    o.add(rbox((0, 0.215, 0.08), (0.2, 0.1, 0.46), 0.025), BLACK, RUBBER, 50)
    o.add(sweep([(0, 0.42, 0.56), (0, 0.6, 0.5)], ngon(0.028, 6)), DARK, HARD, 70)
    # scudo
    def shield(y, zc, hw):
        f = [(hw * u, y, zc - 0.1 * u * u) for u in (-1, -0.55, 0, 0.55, 1)]
        return f + [(x, y, z - 0.035) for x, y, z in reversed(f)]
    o.add(loft([shield(0.27, 0.4, 0.2), shield(0.5, 0.455, 0.215), shield(0.72, 0.49, 0.2),
                shield(0.89, 0.475, 0.14)]), WHITE, PAINT, 60)
    # manubrio con faro, specchi
    o.add(rbox((0, 0.94, 0.44), (0.3, 0.13, 0.2), 0.045), WHITE, PAINT, 60)
    o.add(revolve([(0, 0.012), (0.045, 0.01), (0.06, -0.004)], 10, (0, 0.94, 0.54), 'z'), LAMP, GLASS, 50)
    o.add(sweep([(0, 0.84, 0.46), (0, 0.9, 0.445)], ngon(0.04, 6)), BLACK, RUBBER, 70)
    for sd in (-1, 1):
        o.add(sweep([(sd * 0.12, 0.95, 0.42), (sd * 0.325, 0.955, 0.37)], ngon(0.016, 6)), seat, RUBBER, 70)
        o.add(tube((sd * 0.16, 0.97, 0.42), (sd * 0.245, 1.06, 0.4), 0.006), DARK, HARD, 100)
        o.add(rbox((sd * 0.255, 1.062, 0.398), (0.1, 0.07, 0.016), 0.006), BLACK, RUBBER, 50)
        o.add(sweep([(sd * 0.068, 0.205, 0.62), (sd * 0.064, 0.4, 0.555)], ngon(0.016, 5)), DARK, HARD, 100)
        o.add(sweep([(sd * 0.09, 0.2, -0.1), (sd * 0.15, 0.008, -0.04)], ngon(0.012, 4)), DARK, HARD, 100)
    # parafango anteriore
    o.add(sweep(arc(0.205, 0.62, 0.232, 8, 150, 7), [(-0.012, -0.06), (0.012, -0.048), (0.024, 0), (0.012, 0.048),
                                                   (-0.012, 0.06)], up=(1, 0, 0)), WHITE, PAINT, 50)
    # motore, marmitta, fanalino, targa, portapacchi
    o.add(rbox((-0.1, 0.22, -0.4), (0.12, 0.17, 0.52), 0.03), BLACK, RUBBER, 50)
    o.add(sweep([(0.13, 0.2, -0.2), (0.15, 0.24, -0.42), (0.16, 0.3, -0.82)], ngon(0.048, 8), up=(1, 0, 0)),
          STEEL, HARD, 60)
    o.add(box((0, 0.645, -0.862), (0.12, 0.05, 0.022)), TAIL, HARD)
    o.add(sweep(arc(0.205, -0.6, 0.235, 128, 205, 4), rect(0.004, 0.055), up=(1, 0, 0)), BLACK, RUBBER, 50)
    o.add(box((0, 0.43, -0.842), (0.13, 0.1, 0.008)), PLATE, HARD)
    o.add(sweep([(-0.08, 0.79, -0.7), (0.08, 0.79, -0.7), (0.08, 0.8, -0.868), (-0.08, 0.8, -0.868)],
                ngon(0.008, 4, PI / 4), up=(0, 1, 0), closed=True), DARK, HARD, 100)
    return o, None


def crate():
    o = Obj('crate')
    rg = lambda a, b, y: [(-a, y, -b), (0, y, -b), (a, y, -b), (a, y, b), (0, y, b), (-a, y, b)]
    fs = o.add(loft([rg(0.285, 0.185, 0), rg(0.3, 0.2, 0.24), rg(0.28, 0.18, 0.24), rg(0.268, 0.168, 0.02)]),
               WHITE, PAINT, 30)
    sides = fs[:6]
    new = bmesh.ops.inset_individual(o.bm, faces=sides, thickness=0.028, depth=-0.012)['faces']
    for f in new:
        o.paint(f, shade(0.92), PAINT)
    for f in sides:
        o.paint(f, shade(0.78), PAINT)
    for f in fs[12:]:
        o.paint(f, shade(0.85), PAINT)
    o.crease(new + sides, 30)
    return o, None


def pallet():
    o = Obj('pallet')
    woods = [lin(h) for h in ('8f8068', '857660', '97886c', '7c6f5a', '8a7b5f')]
    n = [0]

    def b(c, s, sides='xXyYzZ'):
        n[0] += 1
        o.add(box(c, s, sides), woods[n[0] * 3 % 5], WOOD, 30)
    for z, w in ((-0.3275, 0.145), (-0.1638, 0.1), (0, 0.145), (0.1638, 0.1), (0.3275, 0.145)):
        b((0, 0.133, z), (1.2, 0.022, w))
    for x in (-0.5275, 0, 0.5275):
        b((x, 0.111, 0), (0.145, 0.022, 0.8))
        for z, d in ((-0.35, 0.1), (0, 0.145), (0.35, 0.1)):
            b((x, 0.061, z), (0.145, 0.078, d), 'xXzZ')
    for z, w in ((-0.35, 0.1), (0, 0.145), (0.35, 0.1)):
        b((0, 0.011, z), (1.2, 0.022, w))
    return o, None


def rim(o, x, z, r, half):
    """Ruota come solido: due cerchi."""
    return [(x + s * half, r + r * math.sin(a), z + r * math.cos(a)) for s in (-1, 1) for a in (2 * PI * i / 12 for i in range(12))]


def slab(x, y0, y1, z0, z1):
    return [(sx * x, y, z) for sx in (-1, 1) for y in (y0, y1) for z in (z0, z1)]


def chain(pts):
    """Involucro convesso in piano, in senso antiorario."""
    pts = sorted(set(pts))

    def side(seq):
        h = []
        for p in seq:
            while len(h) >= 2 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(p)
        return h[:-1]
    return side(pts) + side(pts[::-1])


def beyond(ring, p):
    """Di quanto un punto sporge da un contorno convesso antiorario."""
    return max(((b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1])) / math.dist(a, b) for a, b in zip(ring, ring[1:] + ring[:1]))


def outline(pts):
    """Contorno convesso senza i punti che lo spostano di meno di quattro millimetri."""
    ring = chain(pts)
    i = 0
    while i < len(ring) and len(ring) > 8:
        a, p, b = ring[i - 1], ring[i], ring[(i + 1) % len(ring)]
        if abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / math.dist(a, b) < 0.004:
            ring.pop(i)
        else:
            i += 1
    return ring


def slices(S, step=0.2):
    """La carrozzeria a fette convesse, tagliate dalla stessa superficie che si vede."""
    def cut(c):
        pts = []
        for e in S.bare.edges:
            a, b = e.verts[0].co, e.verts[1].co
            if (a.z - c) * (b.z - c) < 0:
                t = (c - a.z) / (b.z - a.z)
                pts.append((round(a.x + (b.x - a.x) * t, 4), round(a.y + (b.y - a.y) * t, 4)))
        return outline(pts)
    zs = [v.co.z for v in S.bare.verts]
    cuts = [max(zs) - 0.004]
    for z in [t.z for t in S.st[1:-1]] + [min(zs) + 0.004]:
        a, n = cuts[-1], max(1, math.ceil((cuts[-1] - z) / step))
        cuts += [a + (z - a) * i / n for i in range(1, n + 1)]
    out = []
    for a, b in zip(cuts, cuts[1:]):
        A, B = cut(a), cut(b)
        # a metà fetta due sezioni convesse danno la loro media: lì servono solo i punti dove la lamiera gonfia di più
        mean = chain([((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) for p in A for q in B])
        out.append([(x, y, a) for x, y in A] + [(x, y, b) for x, y in B]
                   + [(x, y, (a + b) / 2) for x, y in cut((a + b) / 2) if beyond(mean, (x, y)) > 0.004])
    return out


def solids(o, S):
    """Forme contro cui si urta e su cui si cammina: pezzi convessi, nello spazio del modello. Sotto resta libero."""
    n = o.name
    if n == 'ape':
        x, z0, z1, t = 0.63, -1.27, 0.1, 0.03
        parts = slices(S)
        parts += [slab(x, 0.54, 0.6, z0, z1), slab(0.31, 0.25, 0.55, -1.15, 0.11), slab(x, 0.6, 0.9, z0, z0 + t), slab(x, 0.6, 0.9, z1 - t, z1)]
        parts += [[(sd * a, y, z) for a in (x - t, x) for y in (0.6, 0.9) for z in (z0, z1)] for sd in (1, -1)]
        parts += [rim(o, sd * 0.545, -0.6, 0.2, 0.055) for sd in (1, -1)] + [rim(o, 0, 0.98, 0.2, 0.045)]
    elif S is not None:
        parts = slices(S) + S.solid + [rim(o, sd * (S.half - 0.02 - S.wd / 2), z, S.r, S.wd / 2) for _, z, _ in S.wells for sd in (1, -1)]
    elif n == 'bin':
        parts = [[(sx * x, y, sz * z) for sx in (1, -1) for sz in (1, -1) for x, y, z in ((0.5, 0, 0.37), (0.62, 1.0, 0.5), (0.63, 1.075, 0.505))],
                 [(sx * x, 1.07 + h * k, z) for x, k in ((0.655, 0.5), (0.6, 0.86), (0, 1)) for sx in (1, -1)
                  for z, h in ((-0.515, 0), (-0.47, 0.14), (-0.25, 0.26), (0.05, 0.28), (0.33, 0.18), (0.52, 0.05), (0.535, 0))]]
    elif n == 'scooter':
        parts = [slab(0.16, 0.12, 0.745, -0.83, 0), [(sx * x, y, z) for sx in (1, -1) for x, y, z in ((0.09, 0.73, -0.74), (0.15, 0.835, -0.62), (0.15, 0.815, -0.36), (0.13, 0.795, -0.14), (0.07, 0.75, -0.02), (0.15, 0.7, -0.62), (0.13, 0.7, -0.14))],
                 slab(0.19, 0.17, 0.324, 0, 0.4), slab(0.2, 0.27, 0.88, 0.4, 0.47), slab(0.3, 0.88, 1.0, 0.36, 0.53), rim(o, 0, 0.62, 0.205, 0.05), rim(o, 0, -0.6, 0.205, 0.05)]
    else:
        return None
    return [[round(c, 3) for x, y, z in part for c in (x, y, z + o.shift)] for part in parts]


VEHICLES = (car_city, car_suv, car_estate, car_van, car_mini)


def objects():
    """I veicoli due volte: da vicino e, più leggeri, da lontano."""
    specs = [make() for make in VEHICLES]
    return ([(vehicle(S), S) for S in specs] + [(vehicle(S, True), None) for S in specs]
            + [ape(), trolley(), bin_(), bike(), scooter(), crate(), pallet()])


def export(obs):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
        export_attributes=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True, export_materials='NONE', export_texcoords=False,
        export_normals=True, export_tangents=False, export_animations=False, export_skins=False,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False)
    print(f'{OUT}: {os.path.getsize(OUT) / 1e6:.2f} MB')


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    built = objects()
    obs = [o.build() for o, S in built]
    export(obs)
    with open(SOLID, 'w') as f:
        json.dump({o.name: s for o, S in built if (s := solids(o, S))}, f, separators=(',', ':'))
