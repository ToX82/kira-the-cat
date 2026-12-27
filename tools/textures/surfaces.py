"""Trame dei materiali: R tono, G fondo che affiora, B altezza. Ripetibili, 1024 px, seme fisso.

Ogni materiale costruisce la propria struttura (giunti, crepe, scaglie) su campiture larghe passate
al filtro di Kuwahara: zone piatte e bordi netti, come una pittura stesa a pennello largo.
Le immagini si salvano capovolte: sui muri v cresce verso l'alto e la riga 0 del file è il piede.
Uso: tools/.venv/bin/python tools/textures/surfaces.py [nomi…]   (foglio di prova in tools/textures/prova/)
"""
import functools, math, os, pathlib, sys, zlib
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw
from scipy import fft, ndimage, spatial

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'tex' / 'surface'
PROOF = pathlib.Path(os.environ.get('DIR_PROVA', pathlib.Path(__file__).parent / 'prova'))
S = 1024
Y, X = np.mgrid[:S, :S].astype(np.float32)
TAU = math.tau
# Lato in metri (kinds.ts), colore steso e colore che affiora (surface.ts): servono solo al foglio di prova
LOOK = {
    'plaster': (4, '#e8c48c', '#8a6f5c'), 'panel': (4.8, '#b4aea2', '#4b4a47'), 'sheet': (3, '#3f7186', '#7a4630'),
    'asphalt': (5, '#6b6a70', '#2f3034'), 'paving': (2.4, '#b3a698', '#4a443e'), 'tile': (2.4, '#b8674a', '#5d5a44'),
    'bark': (1.2, '#75665a', '#2b2521'), 'wood': (1.6, '#77634f', '#352a24'), 'concrete': (3, '#a9a59b', '#54524c'),
    'gravel': (2.5, '#9d9182', '#4f473d'),
}


# ---------- attrezzi ----------

def wrapd(a, period=S):
    """Distanza con segno dal multiplo più vicino del periodo."""
    return (a + period / 2) % period - period / 2


def fbm(rng, low, high, slope=2.0, stretch=(1, 1), size=S):
    """Rumore spettrale ripetibile, deviazione 1. stretch > 1 su un asse allunga le forme lungo quell'asse."""
    f = np.fft.fftfreq(size) * size
    fx, fy = np.meshgrid(f, f)
    r = np.hypot(fx * stretch[0], fy * stretch[1])
    r[0, 0] = 1
    amp = r ** -slope * (r >= low) * (r <= high)
    amp[0, 0] = 0
    field = np.fft.ifft2(np.fft.fft2(rng.normal(size=(size, size))) * amp).real
    return (field / field.std()).astype(np.float32)


def blur(a, sigma):
    return ndimage.gaussian_filter(a, sigma, mode='wrap')


@functools.lru_cache(maxsize=64)
def sectors(size, radius, stretch, angle, count=8):
    f = np.fft.fftfreq(size) * size
    dx, dy = np.meshgrid(f, f)
    c, s = math.cos(angle), math.sin(angle)
    u, v = (dx * c + dy * s) / stretch, -dx * s + dy * c
    bell = np.exp(-(u * u + v * v) / (radius * radius / 2))
    turn = np.arctan2(v, u)
    out = []
    for i in range(count):
        w = bell * np.clip(np.cos(turn - i * TAU / count), 0, 1) ** 6
        out.append(fft.rfft2((w / w.sum()).astype(np.float32)))
    return out


def kuwahara(a, radius, stretch=1.0, angle=0.0, q=8):
    """Kuwahara generalizzato per via spettrale: sceglie il settore più calmo attorno a ogni punto."""
    a = a.astype(np.float32)
    fa, fa2 = fft.rfft2(a), fft.rfft2(a * a)
    floor = a.var() * 1e-4 + 1e-9
    num = den = 0
    for w in sectors(len(a), radius, stretch, round(angle, 4)):
        m = fft.irfft2(fa * w, s=a.shape)
        k = (np.maximum(fft.irfft2(fa2 * w, s=a.shape) - m * m, 0) + floor) ** (-q / 2)
        num, den = num + m * k, den + k
    return num / den


def paint(a, radius, stretch=2.2, steps=6):
    """Kuwahara anisotropo: il pennello si allunga lungo i bordi della struttura."""
    soft = blur(a, radius * .35)
    gx, gy = ndimage.sobel(soft, 1, mode='wrap'), ndimage.sobel(soft, 0, mode='wrap')
    jxx, jyy, jxy = (blur(j, radius) for j in (gx * gx, gy * gy, gx * gy))
    along = (.5 * np.arctan2(2 * jxy, jxx - jyy) + math.pi / 2) % math.pi
    firm = np.sqrt((jxx - jyy) ** 2 + 4 * jxy ** 2) / (jxx + jyy + 1e-9)
    slot = along / (math.pi / steps)
    lo, t = np.floor(slot).astype(int) % steps, slot % 1
    out = np.zeros_like(a, dtype=np.float32)
    for k in range(steps):
        layer = kuwahara(a, radius, stretch, k * math.pi / steps)
        out += layer * (np.where(lo == k, 1 - t, 0) + np.where((lo + 1) % steps == k, t, 0))
    return kuwahara(a, radius) * (1 - firm) + out * firm


def wash(rng, low, high, radius, stretch=(1, 1), slope=1.5):
    """Campitura a mano libera: macchie larghe, passaggi lenti e qualche bordo deciso. Valori in circa ±1.
    Si dipinge a metà risoluzione: le forme sono larghe e il bordo resta morbido come una pennellata."""
    f = paint(fbm(rng, low, high * 3, slope, stretch, S // 2), radius / 2)
    f = ndimage.zoom(f, 2, order=3, mode='grid-wrap', grid_mode=True)
    return np.clip(f / (2.2 * f.std()), -1, 1)


def flakes(rng, part, low=2, high=30, radius=8, extra=0, stretch=(1, 1)):
    """Scaglie saltate: isole dal bordo netto e spigoloso, di taglie diverse, raccolte a gruppi."""
    f = kuwahara(fbm(rng, low, high, 1.25, stretch), radius, q=14)
    f = f / f.std() + fbm(rng, 2.5, 6) * .6 + extra
    return sharp(f, share(f, part))


def sharp(field, level, px=1.0):
    """Maschera col bordo netto (largo px) dove il campo supera il livello."""
    g = np.hypot(ndimage.sobel(field, 1, mode='wrap'), ndimage.sobel(field, 0, mode='wrap')) / 8
    return np.clip((field - level) / np.maximum(g, 1e-4) / px + .5, 0, 1)


def share(field, part):
    """Livello che lascia sopra di sé la parte d'area chiesta."""
    return np.quantile(field, 1 - part)


def nearest(mask, pad=160):
    """Distanza in pixel dai punti accesi e indici del più vicino, su un piano che si ripete."""
    d, (iy, ix) = ndimage.distance_transform_edt(np.pad(~mask, pad, mode='wrap'), return_indices=True)
    c = np.s_[pad:-pad, pad:-pad]
    return d[c].astype(np.float32), (iy[c] - pad) % S, (ix[c] - pad) % S


def strokes(paths):
    """Segni a mano: elenco di (punti N×2 in x,y; mezza larghezza, anche variabile lungo il segno)."""
    pts = np.vstack([p for p, _ in paths]) % S
    wide = np.maximum(np.concatenate([np.broadcast_to(w, len(p)) for p, w in paths]), .8).astype(np.float32)
    d, i = spatial.cKDTree(pts, boxsize=S).query(np.c_[X.ravel(), Y.ravel()], distance_upper_bound=wide.max() + 2, workers=2)
    return np.clip(np.append(wide, 0)[i] - d + .5, 0, 1).reshape(S, S).astype(np.float32)


def wander(rng, length, heading, sway=.5, period=200, jitter=.3, start=None):
    """Linea che serpeggia: direzione media, oscillazione lenta e un po' di caso."""
    t = np.arange(int(length))
    g = ndimage.gaussian_filter1d(rng.normal(size=t.size), 30, mode='wrap')
    a = heading + sway * np.sin(t / period * TAU + rng.uniform(0, TAU)) + g / g.std() * jitter
    return (rng.uniform(0, S, 2) if start is None else np.asarray(start)) + np.cumsum(np.c_[np.cos(a), np.sin(a)], 0)


def ledge(mask, px=3):
    """Ombra sotto il bordo alto di uno strato saltato: lo spessore della vernice o dell'intonaco."""
    return mask * (1 - np.roll(mask, px, 0))


def run(mask, decay):
    """Colatura: ogni punto acceso lascia sotto di sé una scia che si spegne."""
    out, row = np.empty_like(mask), np.zeros(S, np.float32)
    for y in list(range(S)) * 2:
        row = np.maximum(mask[y], row * decay)
        out[y] = row
    return out


# ---------- materiali: ognuno restituisce tono (±1), fondo (0–1), altezza (±1) ----------

def plaster(rng):
    tone = wash(rng, 1.5, 8, 26) * .5 + wash(rng, 1.2, 3, 30, slope=2.2) * .2
    # Aloni d'umidità che scendono: larghi, appena più scuri
    tone -= np.clip(wash(rng, 2, 7, 18, (2.5, 1)), 0, 1) * .22
    bare = flakes(rng, .045, 3, 40, 6)
    bare = np.maximum(bare, flakes(rng, .06, 14, 70, 3) * (blur(bare, 12) > .1))
    brick = wash(rng, 6, 26, 7) * .55
    tone = tone * (1 - bare) + (brick - .1) * bare - ledge(bare, 4) * .75
    tone += np.clip(blur(bare, 5) - bare, 0, 1) * .5
    cracks = strokes([(wander(rng, rng.uniform(250, 600), rng.normal(math.pi / 2, .5), .12, 130, .22), rng.uniform(.8, 1.1)) for _ in range(5)])
    return tone - cracks * .8, bare, -blur(bare, .8) * .55 - cracks * .3


def panel(rng):
    lane = np.floor(X / 256).astype(int)
    tone = wash(rng, 1.3, 7, 28) * .32 + rng.normal(0, .13, 4)[lane]
    dj, dh = np.abs(wrapd(X, 256)), np.abs(wrapd(Y))
    joint = np.clip(2.3 - dj, 0, 1)
    seam = np.clip(1.6 - dh, 0, 1) * .6
    # Colature dal bordo alto e dai fori: strisce strette che si spengono scendendo
    drips = np.zeros((S, S), np.float32)
    for _ in range(46):
        x0 = rng.choice([rng.uniform(0, S), rng.choice(4) * 256 + rng.normal(0, 9)], p=[.6, .4])
        w, reach, force = rng.uniform(2.5, 13), rng.uniform(90, 760), rng.uniform(.1, .34) * rng.choice([1, 1, 1, -.6])
        bend = np.interp(Y[:, 0], np.linspace(0, S, 9), rng.normal(0, w * .5, 9))
        drips += force * np.exp(-(wrapd(X - x0 - bend[:, None]) / w) ** 2) * np.clip(1 - Y / reach, 0, 1) ** 1.4
    holes = [(64 + 128 * i, 128 + 256 * j) for i in range(8) for j in range(4)]
    spots = strokes([(np.array([[x, y]], float), 5.5) for x, y in holes])
    for x, y in holes:
        drips += .22 * np.exp(-(wrapd(X - x) / 3.5) ** 2) * np.clip(1 - wrapd(Y - y - 60) / 60, 0, 2) * (np.abs(wrapd(Y - y - 60)) < 60) / 2
    chip = kuwahara(fbm(rng, 6, 30, 2), 5) + np.exp(-dj / 9) * 1.6 + np.exp(-dh / 9) * .9
    chips = sharp(chip, share(chip, .008))
    pores = fbm(rng, 30, 110, 1.5) + fbm(rng, 2, 6) * .8
    pits = sharp(pores, share(pores, .003))
    bare = np.maximum.reduce([joint, spots, chips, seam])
    tone = kuwahara(tone - drips, 3) - pits * .5 + np.clip(4.5 - np.abs(dj - 5), 0, 1) * .14 - ledge(chips) * .5
    return tone, bare, -blur(np.maximum(joint, spots), 1) * .7 - chips * .4 - pits * .35 - seam * .5


def sheet(rng):
    tone = wash(rng, 1.3, 5, 34) * .2
    chips = flakes(rng, .045, 2, 30, 7, stretch=(1.6, 1))
    chips = np.maximum(chips, flakes(rng, .07, 16, 70, 3) * (blur(chips, 14) > .08))
    # Ruggine colata sotto le chiazze: scie strette, solo in certe colonne
    lanes = np.clip(fbm(rng, 30, 140, 1.2, (1, 40)) * 1.6 - .9, 0, 1)
    flow = blur(run(chips, .9915) * lanes, (3, .8)) * (1 - chips)
    rust = np.clip(run(chips, .975), 0, 1) * (1 - chips) * .22
    scratches = []
    for _ in range(26):
        a = rng.normal(0, .22) + rng.choice([0, math.pi / 2], p=[.8, .2])
        scratches.append((wander(rng, rng.uniform(50, 420), a, .06, 400, .05), rng.uniform(.45, 1.1)))
    lines = strokes(scratches)
    deep = lines * (fbm(rng, 3, 12) > .5)
    bare = np.maximum.reduce([chips, flow * .75 + rust, deep * .85])
    mottle = wash(rng, 7, 30, 6) * .5
    tone = tone * (1 - chips) + (mottle - .15) * chips - ledge(chips, 3) * .7 + np.clip(blur(chips, 2.5) - chips, 0, 1) * .55
    tone = tone + (lines - deep) * .4 - flow * .2
    return tone, bare, -blur(chips, .7) * .5 - lines * .22


def asphalt(rng):
    tone = wash(rng, 1.2, 6, 36) * .4
    bare = np.zeros((S, S), np.float32)
    high = np.zeros((S, S), np.float32)
    # Rappezzi: rettangoli dai bordi appena mossi, di età diverse, sigillati lungo il perimetro
    wobble = fbm(rng, 5, 24, 2) * 5
    for cx, cy, w, h, a, shade in ((230, 300, 190, 120, .08, -.42), (700, 760, 120, 210, -.05, .26), (820, 210, 95, 70, .3, -.3), (330, 820, 70, 60, -.2, .2)):
        dx, dy = wrapd(X - cx), wrapd(Y - cy)
        u, v = dx * math.cos(a) + dy * math.sin(a), -dx * math.sin(a) + dy * math.cos(a)
        d = np.minimum(w - np.abs(u), h - np.abs(v)) + wobble
        inside = np.clip(d + .5, 0, 1)
        tone = tone * (1 - inside) + (shade + wash(rng, 3, 12, 12) * .12) * inside
        bare = np.maximum(bare, np.clip(3.2 + wobble * .25 - np.abs(d), 0, 1) * (rng.random() < .8))
        high += inside * .12 * np.sign(-shade)
    # Crepe sigillate col catrame: nastri scuri, larghi e serpeggianti
    seals = []
    for heading, reach in ((.2, 900), (1.5, 480)):
        p = wander(rng, reach, heading, .4, rng.uniform(220, 340), .22)
        w = 2.6 + 1.3 * np.sin(np.arange(len(p)) / 37 + rng.uniform(0, 6)) + np.abs(ndimage.gaussian_filter1d(rng.normal(size=len(p)), 8)) * 6
        seals.append((p, w))
    tar = strokes(seals)
    hair = strokes([(wander(rng, rng.uniform(120, 380), rng.uniform(0, TAU), .3, 90, .6), rng.uniform(.5, .9)) for _ in range(5)])
    # Chiazze d'olio: cuore netto e alone morbido
    oil = np.zeros((S, S), np.float32)
    for _ in range(6):
        cx, cy, r = rng.uniform(0, S), rng.uniform(0, S), rng.uniform(18, 50)
        oil = np.maximum(oil, np.exp(-(wrapd(X - cx) ** 2 + (wrapd(Y - cy) * rng.uniform(.8, 1.4)) ** 2) / (r * r)))
    oil = oil + fbm(rng, 6, 30, 2) * .12
    stain = np.clip(blur(oil, 6) * 1.2, 0, 1) * .3 + sharp(oil, .55) * .28
    # Granello: inerti chiari radi, a gruppi; nient'altro
    grit = fbm(rng, 28, 90, 1.2) + fbm(rng, 2, 7) * .9
    specks = sharp(grit, share(grit, .035), 1.5)
    tone = kuwahara(tone - stain, 3) + specks * .2 - hair * .8
    bare = np.maximum(bare, tar)
    return tone + tar * .1, bare, high + tar * .2 + specks * .05 - hair * .3


def paving(rng):
    bw, bh = S / 10, S / 20
    row = np.floor(Y / bh).astype(int)
    xo = (X + (row % 2) * bw / 2) % S
    col = np.floor(xo / bw).astype(int)
    px, py = xo - (col + .5) * bw, Y - (row + .5) * bh
    per = lambda values: values[row, col].astype(np.float32)
    gaps = [per(rng.uniform(.7, 2.8, (20, 10))) for _ in range(4)]
    ax = np.minimum(px + bw / 2 - gaps[0], bw / 2 - px - gaps[1])
    ay = np.minimum(py + bh / 2 - gaps[2], bh / 2 - py - gaps[3])
    d = np.where((ax < 4) & (ay < 4), 4 - np.hypot(4 - ax, 4 - ay), np.minimum(ax, ay))
    # Spigoli rotti: un angolo tagliato di sbieco
    broken, sx, sy = per(rng.random((20, 10)) < .13), per(rng.choice([-1, 1], (20, 10))), per(rng.choice([-1, 1], (20, 10)))
    cut = ((bw / 2 - sx * px) * per(rng.uniform(.5, .9, (20, 10))) + (bh / 2 - sy * py)) / 1.25 - per(rng.uniform(7, 20, (20, 10))) + fbm(rng, 20, 60) * 1.5
    d = np.where(broken > 0, np.minimum(d, cut), d)
    brick = np.clip(d + .5, 0, 1)
    shade = rng.normal(0, .26, (20, 10)) + rng.choice([0, -.55, .4], (20, 10), p=[.84, .1, .06])
    lean = per(rng.normal(0, .0035, (20, 10))) * px + per(rng.normal(0, .005, (20, 10))) * py
    dirt = wash(rng, 1.5, 7, 22) * .26
    face = per(shade) + lean + dirt - np.clip(1 - d / 5, 0, 1) * .16
    # Muschio: riempie i giunti a tratti e in qualche punto sale sul bordo del mattone
    moss = wash(rng, 2, 8, 16)
    creep = np.clip((3 + fbm(rng, 10, 40) * 4 - d) * .7, 0, 1) * (moss > .6)
    bare = np.maximum((1 - brick) * np.clip(moss * 4 + .2, 0, 1), creep)
    tone = face * brick - (1 - brick) * .85
    tone = tone * (1 - creep) + creep * (fbm(rng, 10, 40) * .2 - .1)
    height = np.clip(d / 5, -1, 1) * .22 + lean * 2 - creep * .1
    return tone, bare, blur(height, .7)


def tile(rng):
    cols, rows = 12, 7
    pitch, lap = S / cols, S / rows
    col = np.floor(X / pitch).astype(int)
    slip = rng.normal(0, 5, cols)
    yy = (Y + slip[col]) % S
    row = np.floor(yy / lap).astype(int)
    t = yy / lap - row                                    # 0 in alto, 1 sul bordo che sormonta il coppo sotto
    per = lambda values: values[row, col].astype(np.float32)
    cx = X - (col + .5) * pitch + per(rng.normal(0, 2.2, (rows, cols))) + (t - .5) * per(rng.normal(0, 5, (rows, cols)))
    half = pitch * (.3 + .075 * t) + per(rng.normal(0, 1.2, (rows, cols)))
    arc = np.sqrt(np.clip(1 - (cx / half) ** 2, 0, 1))
    cover = np.clip(half - np.abs(cx) + .5, 0, 1)
    shade = rng.normal(0, .24, (rows, cols)) + rng.choice([0, -.6, .45], (rows, cols), p=[.82, .1, .08])
    stain = wash(rng, 2, 9, 16) * .22 + wash(rng, 2, 8, 12, (1, 3)) * .14
    lip = np.clip((t - .93) / .05, 0, 1) - np.clip((.075 - t) / .075, 0, 1) * 1.1      # bordo chiaro, ombra subito sotto
    top = per(shade) + stain - (1 - arc) ** 1.3 * .8 + np.exp(-((cx / half + .3) / .22) ** 2) * .22 + lip * .55
    # Canali: i coppi rovesci, in ombra, coi bordi sfalsati di mezzo passo
    ty = ((Y + lap / 2 + slip[col] * .5) % lap) / lap
    gutter = -.62 + stain * .5 + np.clip(1 - np.abs(wrapd(X, pitch)) / (pitch * .16), 0, 1) * .25 - np.clip((.07 - ty) / .07, 0, 1) * .3
    tone = top * cover + gutter * (1 - cover)
    bare = flakes(rng, .055, 3, 36, 6, (1 - cover) * .8 + lip * .4)
    bare = np.maximum(bare, flakes(rng, .06, 20, 80, 3) * (blur(bare, 12) > .1))
    tone = tone * (1 - bare * .6) + bare * wash(rng, 8, 30, 5) * .3
    height = cover * (.15 + arc * .55 + t * .25) - (1 - cover) * .65 + bare * .06
    return tone, bare, blur(height, .8)


def bark(rng):
    # Placche: celle di Voronoi tirate in verticale, coi bordi mossi
    n, pull = 56, 3.8
    seeds = rng.uniform(0, S, (n, 2))
    wx = X + fbm(rng, 2, 9, 2, (1, 2.5)) * 16 + fbm(rng, 8, 30, 2, (1, 3)) * 4
    wy = Y + fbm(rng, 2, 8) * 30
    tree = spatial.cKDTree(seeds * (pull, 1), boxsize=(S * pull, S))
    dist, idx = tree.query(np.c_[(wx.ravel() % S) * pull, wy.ravel() % S], k=2, workers=2)
    edge = ((dist[:, 1] - dist[:, 0]) / 2 / pull).reshape(S, S).astype(np.float32)        # pixel dal solco, in orizzontale
    plate = idx[:, 0].reshape(S, S)
    width = 2 + np.clip(fbm(rng, 2, 9, 2, (1, 3)), -1, 3) * 1.5 + rng.uniform(0, 1.6, n)[plate]
    furrow = np.clip(width - edge + .5, 0, 1)
    tone = rng.normal(0, .3, n)[plate] + wash(rng, 2, 8, 14, (1, 3)) * .25
    # Screpolature dentro le placche: pochi tagli verticali netti
    grain = fbm(rng, 5, 34, 1.7, (1, 9)) + fbm(rng, 2, 6) * .6
    split = sharp(grain, share(grain, .05)) * (1 - furrow)
    scale = np.clip(edge / 12, 0, 1) ** .6
    tone = kuwahara(tone, 4, 2.5, math.pi / 2) + (scale - .7) * .5 - split * .7
    bare = np.maximum(furrow, split * .45)
    return tone * (1 - furrow) - furrow * .6, bare, blur(scale * .6 - furrow * .8 - split * .3, .8)


def wood(rng):
    planks, tall = 8, S // 8
    board = (Y // tall).astype(int)
    shift = rng.integers(0, S, planks)
    slide = lambda f: np.vstack([np.roll(f[i * tall:(i + 1) * tall], shift[i], 1) for i in range(planks)])       # ogni asse ha la sua venatura
    v = Y - board * tall
    gap = np.clip(2.2 - np.minimum(v, tall - v), 0, 1)
    ends = rng.uniform(0, S, planks)[board]
    gap = np.maximum(gap, np.clip(1.6 - np.abs(wrapd(X - ends)), 0, 1))
    tone = slide(wash(rng, 1.2, 8, 14, (5, 1)) * .36) + rng.normal(0, .13, planks)[board]
    # Fiammature: segni scuri a lente, lunghi e sottili, raccolti a banchi
    flame = slide(kuwahara(fbm(rng, 9, 80, 1.5, (8, 1)), 3, 3) / .55 + fbm(rng, 2, 7, 2, (3, 1)) * .7)
    dashes = sharp(flame, share(flame, .085))
    faint = sharp(flame, share(flame, .22), 3) * .16
    # Vernice consumata: lungo i bordi delle assi e a chiazze stirate nel senso della fibra
    edge = np.exp(-np.minimum(v, tall - v) / 9)
    patch = slide(flakes(rng, .022, 3, 40, 5, 0, (7, 1))) * (1 - gap)
    patch = np.maximum(patch, slide(flakes(rng, .06, 8, 60, 3, 0, (7, 1))) * (edge > .4))
    knots = np.zeros((S, S), np.float32)
    for _ in range(5):
        cx, cy, r = rng.uniform(0, S), (rng.integers(planks) + rng.uniform(.3, .7)) * tall, rng.uniform(7, 13)
        knots = np.maximum(knots, np.clip(r - np.hypot(wrapd(X - cx) * .6, wrapd(Y - cy)) + .5, 0, 1))
    bare = np.maximum.reduce([gap, dashes, patch, knots])
    tone = tone - faint - ledge(patch, 2) * .4 + np.clip(blur(patch, 2) - patch, 0, 1) * .4
    tone = tone * (1 - patch) + patch * (slide(wash(rng, 3, 20, 5, (6, 1))) * .5 + faint * 2)
    cup = np.cos((v / tall - .5) * math.pi) * .18
    return tone - gap * .5, bare, blur(cup - gap * .85 - dashes * .3 - patch * .22 - knots * .3, .7)


def concrete(rng):
    tone = wash(rng, 1.2, 7, 30) * .4
    # Umidità: macchie larghe con la riga di marea sul bordo
    damp = paint(fbm(rng, 1.5, 6, 2.3, (1.8, 1)), 20)
    wet = sharp(damp, share(damp, .2), 14)
    tide = np.clip(sharp(damp, share(damp, .2), 2) - sharp(damp, share(damp, .2) + .07, 2), 0, 1)
    tone -= wet * .28 + tide * .22
    dl = np.abs(wrapd(Y, 256))
    line = np.clip(1.7 - dl, 0, 1)
    chips = flakes(rng, .028, 3, 40, 6, np.exp(-dl / 8) * 1.3)
    pores = fbm(rng, 24, 90, 1.4) + fbm(rng, 2, 6) * 1.1
    pits = sharp(pores, share(pores, .006))
    cracks = strokes([(wander(rng, rng.uniform(300, 700), rng.uniform(0, TAU), .3, 160, .5), rng.uniform(.5, 1)) for _ in range(3)])
    tone = kuwahara(tone, 3) - line * .32 - pits * .6 - cracks * .8
    tone = tone * (1 - chips) + chips * (wash(rng, 10, 40, 4) * .5 - .1) - ledge(chips, 3) * .7 + np.clip(blur(chips, 2.5) - chips, 0, 1) * .4
    return tone, np.maximum(chips, pits * .6), -blur(chips, .7) * .55 - line * .3 - pits * .4 - cracks * .3


def gravel(rng):
    owner = np.zeros((S, S), np.int32)
    tone, height = np.full((S, S), -.7, np.float32), np.full((S, S), -.3, np.float32)
    size, pale = fbm(rng, 3, 9), fbm(rng, 2, 7)
    k = 0
    # Dal grande al piccolo: ogni pietra è un poligono smussato che prende lo spazio rimasto libero
    for lo, hi, tries, need in ((11, 18, 7000, -.1), (6.5, 10.5, 26000, -1.2), (3.6, 6, 60000, -9)):
        for _ in range(tries):
            cx, cy = rng.uniform(0, S, 2)
            ix, iy = int(cx), int(cy)
            if owner[iy, ix] or size[iy, ix] < need + rng.normal(0, .5):
                continue
            r = rng.uniform(lo, hi)
            reach = int(r * 1.5) + 2
            xs, ys = np.arange(ix - reach, ix + reach + 1), np.arange(iy - reach, iy + reach + 1)
            dx, dy = np.meshgrid(xs - cx, ys - cy)
            d = np.full(dx.shape, 1e9, np.float32)
            a0, sides = rng.uniform(0, TAU), rng.integers(5, 8)
            squash = rng.uniform(.62, 1)
            for j in range(sides):
                a = a0 + (j + rng.uniform(-.3, .3)) * TAU / sides
                d = np.minimum(d, r * rng.uniform(.78, 1.12) - (dx * math.cos(a) + dy * math.sin(a) / squash))
            at = np.ix_(ys % S, xs % S)
            free = (owner[at] == 0) & (d > 0)
            if free.sum() < r * r * .9:
                continue
            k += 1
            owner[at] = np.where(free, k, owner[at])
            body = np.clip(d - 1.4 - r * .04, 0, 1) * free
            face = pale[iy, ix] * .25 + rng.normal(0, .22) + rng.choice([0, -.5, .45], p=[.7, .16, .14]) - (dx * .6 + dy * .8) / r * .2 - np.clip(1 - d / (r * .35), 0, 1) * .2
            small = np.clip((r - 3) / 6, .25, 1)
            tone[at] = tone[at] * (1 - body) + face * (.45 + .55 * small) * body
            height[at] = height[at] * (1 - body) + np.minimum(d / (r * .45), 1) * (.08 + r / 110) * body
    bare = np.clip(-tone - .5, 0, 1) * 4
    return kuwahara(tone, 2), np.clip(bare, 0, 1) * (owner == 0), blur(height, .8)


MAKERS = {f.__name__: f for f in (plaster, panel, sheet, asphalt, paving, tile, bark, wood, concrete, gravel)}


# ---------- uscita, misure, foglio di prova ----------

def build(name):
    tone, bare, height = MAKERS[name](np.random.default_rng(zlib.crc32(name.encode())))
    tone = tone - np.average(tone, weights=1.02 - bare)          # la vernice intera resta sul neutro
    rgb = np.dstack([np.clip(c, lo, 1) * 127 + 128 if lo else np.clip(c, 0, 1) * 255 for c, lo in ((blur(tone, .45), -1), (blur(bare, .45), 0), (height, -1))])
    rgb = np.round(rgb).astype(np.uint8)
    Image.fromarray(rgb[::-1]).save(OUT / f'{name}.png', optimize=True)
    return name, rgb


def linear(hex_):
    c = np.array([int(hex_[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def render(name, rgb, across, out):
    """Come nello shader: la trama ripetuta `across` volte su un pannello largo `out` pixel, luce calda radente."""
    _, top, low = LOOK[name]
    reps = math.ceil(across)
    full = np.tile(rgb.astype(np.float32) / 255, (reps, reps, 1))[:int(S * across), :int(S * across)]
    zoom = out / full.shape[1]
    img = np.asarray(Image.fromarray((full * 255).astype(np.uint8)).resize((out, out), Image.BOX if zoom < 1 else Image.BICUBIC), np.float32) / 255
    tone, bare, b = img[..., 0] * 2 - 1, img[..., 1], img[..., 2]
    albedo = linear(top) * (1 + .42 * tone[..., None]) * (1 - bare[..., None]) + linear(low) * (1 + .5 * tone[..., None]) * bare[..., None]
    # Pendenza: differenza a 1,5 texel della trama, per 5 (surface.ts)
    sx, sy = (np.roll(b, -1, 1) - b) * zoom * 7.5, (np.roll(b, -1, 0) - b) * zoom * 7.5
    light = np.array([-.74, -.52, .42])
    lit = np.clip((-sx * light[0] - sy * light[1] + light[2]) / np.sqrt(1 + sx * sx + sy * sy) / light[2], 0, 2.2)
    col = albedo * (np.array([.30, .36, .46]) * .55 + np.array([1, .78, .56]) * .62 * lit[..., None])
    col = np.clip(col, 0, 1)
    return (np.where(col < .0031308, col * 12.92, 1.055 * col ** (1 / 2.4) - .055) * 255).astype(np.uint8)


def detail(grey):
    """Deviazione del dettaglio fine (sotto 1 px di sigma) e medio (tra 1 e 4), su grigi 0–255."""
    g = grey.astype(np.float32)
    one = ndimage.gaussian_filter(g, 1)
    return (g - one).std(), (one - ndimage.gaussian_filter(g, 4)).std()


def proof(done):
    PROOF.mkdir(parents=True, exist_ok=True)
    cells = []
    for name, rgb in done:
        cell = Image.new('RGB', (660, 1350), '#1c1d1f')
        twice, close, far = render(name, rgb, 2, 640), render(name, rgb, 1, 1024)[200:520, 192:832], render(name, rgb, 6, 640)[:320]
        for im, y in ((twice, 30), (close, 680), (far, 1010)):
            cell.paste(Image.fromarray(im), (10, y))
        fine, mid = detail(np.asarray(Image.fromarray(twice).convert('L')))
        ImageDraw.Draw(cell).text((12, 8), f'{name}  {LOOK[name][0]} m   fondo {np.mean(rgb[..., 1]) / 2.55:.1f}%   tono medio {rgb[..., 0].mean():.0f}   dettaglio fine {fine:.2f}  medio {mid:.2f}', fill='#e8e2d4')
        cell.save(PROOF / f'{name}.png')
        cells.append(cell)
        print(f'{name:9}{(OUT / f"{name}.png").stat().st_size / 1e6:6.2f} MB   fondo {np.mean(rgb[..., 1]) / 2.55:5.1f}%   R {rgb[..., 0].mean():5.1f}±{rgb[..., 0].std():4.1f}   dettaglio fine {fine:5.2f}  medio {mid:5.2f}')
    if len(cells) == len(MAKERS):
        sheet_ = Image.new('RGB', (660 * 5, 1350 * 2))
        for i, cell in enumerate(cells):
            sheet_.paste(cell, (i % 5 * 660, i // 5 * 1350))
        sheet_.save(PROOF / 'foglio.png')
        print(f'totale {sum(f.stat().st_size for f in OUT.glob("*.png")) / 1e6:.2f} MB   foglio: {PROOF / "foglio.png"}')


if __name__ == '__main__':
    names = sys.argv[1:] or list(MAKERS)
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(min(len(names), os.cpu_count() or 4)) as pool:
        proof(list(pool.map(build, names)))
