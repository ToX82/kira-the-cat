"""I cumuli del cielo: grappoli di sfere viste di fronte, in una striscia che fa il giro dell'orizzonte.

R, G: da che parte guarda la superficie (destra, alto). B: quanto è spessa la nuvola. A: dove c'è.
La luce la mette lo shader, così le stesse nuvole vanno bene all'alba, a mezzogiorno e di notte.
Uso: tools/.venv/bin/python tools/world/clouds.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

W, H, UP = 4096, 768, 67.5  # gradi di altezza coperti dalla striscia
PX = W / 360
rng = np.random.default_rng(11)


def cluster(wide: float, tall: float) -> list[tuple[float, float, float, float]]:
    """Sfere (x, y, z, raggio) di un cumulo: base quasi piatta, cime a cavolfiore."""
    out, n = [], max(5, int(wide / tall * 5))
    for i in range(n):
        t = (i + 0.5) / n * 2 - 1 + rng.uniform(-0.12, 0.12)
        dome = (1 - abs(t) ** 2.2) * rng.uniform(0.6, 1.0)
        r = tall * (0.2 + 0.3 * max(dome, 0)) * rng.uniform(0.85, 1.15)
        for k in range(1 + int(dome * 3)):
            out.append((t * wide / 2, r * 0.55 + k * r * 0.62, rng.uniform(-0.3, 0.3) * tall, r * (1 - 0.13 * k)))
    # Ogni sfera ne porta di più piccole sulla pelle, e quelle altre ancora
    layer = list(out)
    for scale, count in ((0.5, 9), (0.46, 7)):
        new = []
        for x, y, z, r in layer:
            for _ in range(count):
                a, e = rng.uniform(0, 2 * np.pi), rng.uniform(-0.25, 1.35)
                q = r * scale * rng.uniform(0.7, 1.15)
                d = r * 0.86
                new.append((x + d * np.cos(e) * np.cos(a), y + d * np.sin(e), z + d * np.cos(e) * np.sin(a), q))
        out += new
        layer = new
    return [(x, y, z, r) for x, y, z, r in out if y + r > 0]


def draw(depth: np.ndarray, balls, cx: float, base: float) -> None:
    for x, y, z, r in balls:
        px, py = cx + x * PX, H - (base + y) * PX
        R = r * PX
        x0, x1, y0, y1 = int(px - R) - 1, int(px + R) + 2, max(0, int(py - R) - 1), min(H, int(py + R) + 2)
        if y1 <= y0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        h2 = R * R - (xx + 0.5 - px) ** 2 - (yy + 0.5 - py) ** 2
        inside = h2 > 0
        # La pancia è quasi piatta: un orlo appena ondulato
        inside &= (H - yy - 0.5) / PX > base + 0.35 * np.sin((xx - cx) / PX * 1.1) + 0.2 * np.sin((xx - cx) / PX * 2.7)
        cols = np.arange(x0, x1) % W
        now = depth[y0:y1][:, cols]
        high = np.where(inside, z * PX + np.sqrt(np.maximum(h2, 0)), -1e9)
        depth[y0:y1][:, cols] = np.maximum(now, high)


def blur(a: np.ndarray, s: float) -> np.ndarray:
    pad = int(s * 4) + 1
    wide = np.concatenate([a[:, -pad:], a, a[:, :pad]], 1)
    k = np.exp(-0.5 * (np.arange(-pad, pad + 1) / s) ** 2)
    k /= k.sum()
    v = np.apply_along_axis(lambda r: np.convolve(r, k, 'same'), 1, wide)
    v = np.apply_along_axis(lambda c: np.convolve(np.pad(c, pad, 'edge'), k, 'valid'), 0, v)
    return v[:, pad:-pad]


layers = []
# Lontane e basse, poi vicine e grandi: azimut, base, larghezza, altezza in gradi
far = [(a + rng.uniform(-6, 6), rng.uniform(3.5, 7), rng.uniform(13, 24), rng.uniform(3.2, 5.2)) for a in range(8, 360, 30)]
near = [(28, 19, 38, 13), (97, 27, 30, 10), (158, 17, 34, 13), (222, 25, 42, 14), (289, 18, 30, 11), (336, 33, 24, 8)]
rgba = np.zeros((H, W, 4), np.float32)
for group, soft in ((far, 1.0), (near, 1.5)):
    depth = np.full((H, W), -1e9, np.float32)
    for az, base, wide, tall in group:
        draw(depth, cluster(wide, tall), az * PX, base)
    there = (depth > -1e8).astype(np.float32)
    alpha = np.clip(blur(there, soft * 1.3) * 1.5 - 0.25, 0, 1)
    # Verso il basso la nuvola si scioglie nell'aria
    alpha *= np.clip(blur(np.roll(there, -14, 0), 9) * 2.2 - 0.1, 0, 1)
    # Fuori dalla nuvola la quota scende dolce, così i bordi guardano in fuori
    floor = np.where(there > 0, depth, 0)
    mean = blur(floor, 9) / np.maximum(blur(there, 9), 1e-3)
    full = np.where(there > 0, depth, mean - 12)
    d = blur(full, soft * 1.7) * 0.6 + blur(full, 7) * 0.4
    gx, gy = -np.gradient(d, axis=1), np.gradient(d, axis=0)
    n = np.sqrt(gx * gx + gy * gy + 1)
    # Quanto si è dentro: sfocato largo, serve per le pance in ombra e i bordi accesi in controluce
    inner = np.clip(blur(there, 26) * 1.7 - 0.7, 0, 1)
    hollow = np.clip((blur(full, 10) - full) / 14, 0, 1) * there
    thick = np.clip(inner * 0.75 + hollow * 0.5, 0, 1)
    new = np.stack([gx / n * 0.5 + 0.5, gy / n * 0.5 + 0.5, thick, alpha], -1)
    a = alpha[..., None]
    keep = np.maximum(a, 1e-4)
    under = rgba[..., 3:4] * (1 - a)
    out = a + under
    rgba[..., :3] = np.where(out > 1e-4, (new[..., :3] * keep + rgba[..., :3] * under) / np.maximum(out, 1e-4), new[..., :3])
    rgba[..., 3:4] = out

path = Path(__file__).parents[2] / 'public/tex/clouds.webp'
Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(path, quality=92, alpha_quality=95, method=6, exact=True)
print(path, path.stat().st_size // 1024, 'KB')
