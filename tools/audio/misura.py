"""Misura i WAV resi da rendi.mjs: livello, saturazione, clic, silenzi, altezza, spettro; e ne disegna lo spettrogramma.

Uso: tools/.venv/bin/python tools/audio/misura.py CARTELLA_O_FILE... [--voce] [--foglio nome.png] [--fmax 12000]
"""
import sys, wave
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw


def read(path):
    with wave.open(str(path)) as w:
        sr, ch, n = w.getframerate(), w.getnchannels(), w.getnframes()
        x = np.frombuffer(w.readframes(n), dtype='<i2').astype(np.float64) / 32768
    return x.reshape(-1, ch), sr


def stft(x, sr, win=1024, hop=128):
    w = np.hanning(win)
    pad = np.concatenate([np.zeros(win // 2), x, np.zeros(win)])
    frames = np.lib.stride_tricks.sliding_window_view(pad, win)[::hop] * w
    return np.abs(np.fft.rfft(frames, axis=1)) / (win / 4)


def db(v):
    return 20 * np.log10(np.maximum(v, 1e-9))


def pitch(x, sr, lo=300, hi=1500, win=0.03, hop=0.008):
    """Fondamentale per finestre, con l'autocorrelazione; None dove non c'è voce."""
    n, h = int(win * sr), int(hop * sr)
    out = []
    top = np.sqrt(np.mean(x ** 2)) + 1e-9
    for a in range(0, len(x) - n, h):
        f = x[a:a + n] * np.hanning(n)
        if np.sqrt(np.mean(f ** 2)) < top * 0.12:
            out.append(np.nan)
            continue
        spec = np.fft.rfft(f, 4 * n)
        ac = np.fft.irfft(np.abs(spec) ** 2)
        ac /= ac[0] + 1e-12
        a0, a1 = int(sr / hi), int(sr / lo)
        k = a0 + int(np.argmax(ac[a0:a1]))
        if ac[k] < 0.45:
            out.append(np.nan)
            continue
        # il picco più a sinistra che vale quasi quanto il massimo: evita l'ottava sotto
        for j in range(a0 + 1, k):
            if ac[j] > 0.9 * ac[k] and ac[j] >= ac[j - 1] and ac[j] >= ac[j + 1]:
                k = j
                break
        d = (ac[k - 1] - ac[k + 1]) / (2 * (ac[k - 1] - 2 * ac[k] + ac[k + 1]) + 1e-12)
        out.append(sr / (k + d))
    return np.array(out)


def picture(mono, sr, fmax, height=220, width=None):
    s = db(stft(mono, sr))
    bins = int(fmax / (sr / 2) * (s.shape[1] - 1))
    s = s[:, :bins].T[::-1]
    s = np.clip((s + 90) / 80, 0, 1)
    img = Image.fromarray((s ** 1.3 * 255).astype(np.uint8)).resize((width or max(120, s.shape[1]), height), Image.BILINEAR)
    return img


def measure(path, voice=False):
    x, sr = read(path)
    mono = x.mean(axis=1)
    n = len(mono)
    peak = np.abs(x).max()
    rms = np.sqrt(np.mean(mono ** 2))
    clipped = int((np.abs(x) >= 0.999).sum())
    # clic: salti tra campioni vicini molto più grandi del solito, e bordi non a zero
    d = np.abs(np.diff(mono))
    jump = d.max() if n > 1 else 0
    env = np.sqrt(np.convolve(mono ** 2, np.ones(int(0.05 * sr)) / int(0.05 * sr), 'same'))
    inside = env[int(0.06 * sr):-int(0.06 * sr)] if n > 0.2 * sr else env
    quiet = float((inside < 10 ** (-66 / 20)).mean()) if len(inside) else 0
    # scatti: variazione improvvisa del segnale passa-alto rispetto al suo intorno
    hp = np.abs(np.diff(mono, 2))
    w = max(8, int(0.004 * sr))
    local = np.sqrt(np.convolve(hp ** 2, np.ones(4 * w) / (4 * w), 'same')) + 1e-5
    clicks = int((hp[4 * w:-4 * w] > 14 * local[4 * w:-4 * w]).sum()) if n > 10 * w else 0
    spec = np.abs(np.fft.rfft(mono * np.hanning(n)))
    freqs = np.fft.rfftfreq(n, 1 / sr)
    centroid = float((spec * freqs).sum() / (spec.sum() + 1e-12))
    bands = [(0, 200), (200, 800), (800, 3000), (3000, 8000), (8000, sr / 2)]
    total = (spec ** 2).sum() + 1e-18
    share = ' '.join(f'{10 * np.log10((spec[(freqs >= a) & (freqs < b)] ** 2).sum() / total + 1e-12):5.0f}' for a, b in bands)
    line = (f'{path.stem:28s} {n / sr:6.2f} s  picco {db(peak):6.1f} dB  rms {db(rms):6.1f} dB  saturi {clipped:3d}  scatti {clicks:3d}  bordi {abs(mono[0]):.3f}/{abs(mono[-1]):.3f}'
            f'  salto {jump:.3f}  silenzio {quiet * 100:3.0f}%  centro {centroid:5.0f} Hz  bande[<200,<800,<3k,<8k,>8k] {share}')
    if voice:
        f0 = pitch(mono, sr)
        ok = f0[~np.isnan(f0)]
        if len(ok) > 3:
            # armoniche: energia attorno a k·f0 mediana, nel tratto più forte
            mid = np.nanmedian(ok)
            s = stft(mono, sr, 2048, 256)
            strong = s[np.argsort(s.sum(axis=1))[-max(1, len(s) // 3):]].mean(axis=0)
            fr = np.fft.rfftfreq(2048, 1 / sr)
            har = []
            for k in range(1, 13):
                m = (fr > (k - 0.35) * mid) & (fr < (k + 0.35) * mid)
                har.append(strong[m].max() if m.any() else 0)
            har = db(np.array(har) / max(har))
            line += (f'\n{"":28s} f0 inizio {ok[0]:5.0f}  max {ok.max():5.0f}  mediana {mid:5.0f}  fine {ok[-1]:5.0f} Hz  voce {len(ok) / len(f0) * 100:3.0f}%'
                     f'  picco a {np.nanargmax(f0) / len(f0) * 100:3.0f}%  armoniche dB ' + ' '.join(f'{h:4.0f}' for h in har))
        else:
            line += f'\n{"":28s} altezza non trovata'
    return line, mono, sr


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    flags = sys.argv[1:]
    voice = '--voce' in flags
    fmax = float(flags[flags.index('--fmax') + 1]) if '--fmax' in flags else 12000
    sheet = flags[flags.index('--foglio') + 1] if '--foglio' in flags else None
    for name in ('--foglio', '--fmax', '--colonne', '--larghezza'):
        if name in flags:
            args.remove(flags[flags.index(name) + 1])
    brief = '--breve' in flags
    files = []
    for a in args:
        p = Path(a)
        files += sorted(p.glob('*.wav')) if p.is_dir() else [p]
    tiles = []
    for f in files:
        line, mono, sr = measure(f, voice)
        print(line.split('\n')[-1].replace(' ' * 28, f'{f.stem:28s}') if brief and voice else line)
        if sheet:
            tiles.append((f.stem, picture(mono, sr, fmax, width=int(flags[flags.index('--larghezza') + 1]) if '--larghezza' in flags else None), len(mono) / sr))
    if sheet:
        cols = int(flags[flags.index('--colonne') + 1]) if '--colonne' in flags else 3
        w = max(t[1].width for t in tiles) + 8
        h = tiles[0][1].height + 18
        out = Image.new('L', (w * cols, h * ((len(tiles) + cols - 1) // cols)), 20)
        draw = ImageDraw.Draw(out)
        for i, (name, img, secs) in enumerate(tiles):
            x, y = (i % cols) * w, (i // cols) * h
            out.paste(img, (x, y + 16))
            draw.text((x + 2, y + 2), f'{name}  {secs:.2f} s  0–{fmax / 1000:.0f} kHz', fill=230)
        out.save(sheet)
        print(sheet)


if __name__ == '__main__':
    main()
