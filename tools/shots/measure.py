"""Confronta toni e rumore dei fotogrammi con l'obiettivo. Uso: measure.py immagine…"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

print('                      p5   p25  p50  p75  p95 | satur. | dettaglio 1, 2, 4, 8 px')
for path in ['docs/riferimenti/obiettivo.webp', *sys.argv[1:]]:
    im = Image.open(path).convert('RGB')
    im = im.resize((1200, round(1200 * im.height / im.width)), Image.LANCZOS)
    a = np.asarray(im) / 255
    light, top = a @ [.2126, .7152, .0722], a.max(2)
    sat = ((top - a.min(2)) / np.maximum(top, 1e-6)).mean()
    bands, last = [], light
    for s in (1, 2, 4, 8):
        soft = ndimage.gaussian_filter(light, s)
        bands.append(np.std(last - soft) * 1000)
        last = soft
    print(f"{path.split('/')[-1][:20]:20}", ' '.join(f'{v:.2f}' for v in np.percentile(light, [5, 25, 50, 75, 95])), f'|  {sat:.2f}  |', ' '.join(f'{b:4.1f}' for b in bands))
