"""Trame dipinte del gioco, tutte ripetibili senza giunture: pennellate, foglie, rumore."""
import math, pathlib, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage

OUT = pathlib.Path(__file__).resolve().parents[2] / 'public' / 'tex'


def noise(rng, size, slope, low=1, high=1e9):
    """Rumore frattale costruito nello spettro: si ripete da solo e non mostra griglie."""
    f = np.fft.fftfreq(size) * size
    r = np.hypot(*np.meshgrid(f, f))
    r[0, 0] = 1
    amp = r ** -slope * (r >= low) * (r <= high)
    amp[0, 0] = 0
    field = np.fft.ifft2(np.fft.fft2(rng.normal(size=(size, size))) * amp).real
    return field / field.std()


def spread(a, k=2.2):
    return np.clip(a / (2 * k) + .5, 0, 1)


def leaves():
    """Atlante 4×2 di mazzetti dipinti, 512 px l'uno. R: sagoma, G: chiaro-scuro, B: tinta.
    Riga alta, foglie piccole e fitte a bordo morbido: 0 ovali appuntite (platano, tiglio), 1 tonde (melo, limone, siepe),
    2 a lancia (ulivo, oleandro), 3 ciuffi d'aghi (pino, cipresso). Riga bassa, fiori: 4 corolle a cinque petali,
    5 spighe di lavanda, 6 margherite, 7 brattee di bouganvillea. Nei fiori B dice la parte: 0 gambo verde, 0,5 petalo, 1 cuore giallo.
    Ogni mazzetto sta dentro un tondo: rimpicciolita, la carta resta una macchia tonda e mai un quadrato."""
    cell, up, rng = 512, 2, np.random.default_rng(21)
    big = cell * up
    sheet = np.zeros((cell * 2, cell * 4, 3), np.float32)
    for k in range(8):
        shape, tone, hue = np.zeros((big, big), np.float32), np.full((big, big), .25, np.float32), np.full((big, big), .5, np.float32)

        def dab(cx, cz, angle, length, width, light, tint, form='ovate', rib=.0, grade=.0):
            """Una foglia o un petalo: `angle` è dove punta, la forma dice come si allarga dal picciolo alla punta."""
            reach = int(length + 3)
            x0, z0, x1, z1 = max(0, int(cx) - reach), max(0, int(cz) - reach), min(big, int(cx) + reach), min(big, int(cz) + reach)
            if x1 <= x0 or z1 <= z0:
                return
            dx, dz = np.meshgrid(np.arange(x0, x1) - cx, np.arange(z0, z1) - cz)
            u = np.clip((dx * math.cos(angle) + dz * math.sin(angle)) / length, -1, 1)
            v = (-dx * math.sin(angle) + dz * math.cos(angle)) / width
            arch = np.sqrt(np.clip(1 - u * u, 0, 1))
            wide = {'ovate': arch * (1 - .42 * u) * np.clip((1 - u) * 3.2, 0, 1) ** .45, 'round': arch ** .8, 'lance': arch ** 1.5 * (1 - .15 * u),
                    'needle': arch ** .5, 'petal': arch ** .7 * (1 + .3 * u), 'bract': arch * (1 - .5 * u) * np.clip((1 - u) * 2.5, 0, 1) ** .6}[form]
            body = np.clip((wide - np.abs(v)) * width * .8, 0, 1)
            win = np.s_[z0:z1, x0:x1]
            shape[win] = np.maximum(shape[win], body)
            # Due mezze foglie di tono appena diverso e una nervatura chiara: è ciò che la fa leggere come foglia
            shade = light - grade * (.5 - u) * .5 - .07 * (v > .08) + rib * np.clip(1 - np.abs(v) * 7, 0, 1) * (u < .7)
            tone[win] = tone[win] * (1 - body) + shade * body
            hue[win] = hue[win] * (1 - body) + tint * body

        mid = big / 2
        if k < 4:
            form = ('ovate', 'round', 'lance', 'needle')[k]
            long, slim, count = big * (.074, .052, .088, .07)[k], (.56, .8, .2, .05)[k], (150, 250, 230, 110)[k]
            spots = []
            for _ in range(count):
                # Fitte nel mezzo, rade al bordo: il contorno è fatto di punte di foglia
                a, rho = rng.uniform(0, math.tau), big * (.3 if k == 3 else .40) * rng.uniform(0, 1) ** .62
                spots.append((mid + math.sin(a) * rho * .94, mid + math.cos(a) * rho, a, rho))
            for lz, lx, a, rho in sorted(spots, reverse=True):          # dal basso in su, come tegole
                out = math.atan2(lz - mid, lx - mid)
                high = (mid - lz) / big
                light = np.clip(.56 + high * .8 + (rho / big - .2) * .5 + rng.normal(0, .15), .12, 1)
                tint = np.clip(.5 + rng.normal(0, .16), 0, 1)
                size = long * rng.uniform(.75, 1.2)
                if k == 3:
                    # Un ciuffo: aghi a ventaglio dallo stesso punto
                    for _ in range(11):
                        d = out + rng.normal(0, .55)
                        dab(lx + math.cos(d) * size * .9, lz + math.sin(d) * size * .9, d, size, size * slim * rng.uniform(.8, 1.3), light + rng.normal(0, .06), tint, form)
                else:
                    # Puntano in fuori e un poco in giù, col loro disordine
                    d = out + rng.normal(0, .7) + .3 * math.cos(out)
                    dab(lx, lz, d, size, size * slim * rng.uniform(.85, 1.15), round(light * 5) / 5 * .7 + light * .3, tint, form, .08, .3)
        elif k == 5:
            # Lavanda: gambi sottili e, in cima, spighe di piccoli verticilli
            for i in range(13):
                bx, lean = mid + (i - 6) * big * .058 + rng.normal(0, big * .012), rng.normal(0, .13) + (i - 6) * .028
                top = big * rng.uniform(.1, .26)
                dab(bx + big * .33 * lean, big * .6, -math.pi / 2 - math.atan(lean), big * .34, big * .0045, .45, 0, 'needle')
                for j in range(10):
                    z, w = top + j * big * .03, big * (.014 + .016 * math.sin(math.pi * (j + .8) / 10.6))
                    for sx in (-1, 1):
                        dab(bx + (big * .93 - z) * lean + sx * w * .55, z, -math.pi / 2 + sx * .5, big * .021, w * .8, .5 + rng.uniform(0, .45) - j * .02, .5, 'round')
        else:
            # Fiori a corolle sparse: tra l'una e l'altra si vede il verde che sta dietro
            petals, r0, count, form = {4: (5, .1, 13, 'petal'), 6: (13, .105, 11, 'needle'), 7: (3, .07, 95, 'bract')}[k]
            heads = []
            for _ in range(400):
                a, rho, r = rng.uniform(0, math.tau), big * .37 * rng.uniform(0, 1) ** .5, big * r0 * rng.uniform(.8, 1.15)
                x, z = mid + math.cos(a) * rho, mid + math.sin(a) * rho
                if all(math.hypot(x - hx, z - hz) > (r + hr) * (.36 if k == 7 else .84) for hx, hz, hr in heads):
                    heads.append((x, z, r))
                if len(heads) >= count:
                    break
            for x, z, r in sorted(heads, key=lambda h: -h[1]):
                spin, light = rng.uniform(0, math.tau), rng.uniform(.62, .95)
                for p in range(petals):
                    a = spin + math.tau * p / petals + rng.normal(0, .05)
                    half = r * (.5 if k != 6 else .52)
                    dab(x + math.cos(a) * half, z + math.sin(a) * half, a, half * (1 if k != 6 else .92), half * {4: .62, 6: .21, 7: .66}[k], light + rng.normal(0, .05) - .1 * (p % 2), .5, form, .05 if k == 7 else 0)
                if k != 7:
                    dab(x, z, 0, r * (.2 if k != 6 else .3), r * (.2 if k != 6 else .3), .9, 1, 'round')
        # Fuori dalla sagoma i colori continuano: nessun alone scuro quando la trama rimpicciolisce
        iz, ix = ndimage.distance_transform_edt(shape < .5, return_indices=True, return_distances=False)
        tone, hue = ndimage.gaussian_filter(tone[iz, ix], .8), ndimage.gaussian_filter(hue[iz, ix], 1.2 if k > 3 else 3)
        tile = np.dstack([shape, tone, hue]).reshape(cell, up, cell, up, 3).mean((1, 3))
        z, x = divmod(k, 4)
        sheet[z * cell:(z + 1) * cell, x * cell:(x + 1) * cell] = tile
    Image.fromarray((np.clip(sheet, 0, 1) * 255).astype(np.uint8)).save(OUT / 'leaves.png', optimize=True)


def field():
    """R: macchie larghe. G: grana media. B: nuvole a cumulo (creste morbide)."""
    size, rng = 512, np.random.default_rng(3)
    wide, mid = noise(rng, size, 2.1, 1, 24), noise(rng, size, 1.35, 6, 90)
    puff = sum(np.abs(noise(rng, size, 2.2, f, f * 5)) / 2 ** i for i, f in enumerate((2, 5, 11, 23)))
    puff = -(puff - puff.mean()) / puff.std()
    Image.fromarray((np.dstack([spread(wide), spread(mid), spread(puff, 2)]) * 255).astype(np.uint8)).save(OUT / 'noise.png', optimize=True)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    # Senza argomenti rifà tutto; coi nomi (leaves, field) solo quelli
    wanted = [f for f in (leaves, field) if not sys.argv[1:] or f.__name__ in sys.argv[1:]]
    with ProcessPoolExecutor(2) as pool:
        for job in [pool.submit(f) for f in wanted]:
            job.result()
    for f in sorted(OUT.iterdir()):
        print(f'{f.name:12}{f.stat().st_size / 1e6:6.2f} MB')
