"""Dice dove sono gli scatti di un WAV: tools/.venv/bin/python tools/audio/scatti.py file.wav"""
import sys
import numpy as np
from misura import read

for path in sys.argv[1:]:
    x, sr = read(path)
    mono = x.mean(axis=1)
    hp = np.abs(np.diff(mono, 2))
    w = max(8, int(0.004 * sr))
    local = np.sqrt(np.convolve(hp ** 2, np.ones(4 * w) / (4 * w), 'same')) + 1e-5
    hits = np.nonzero(hp[4 * w:-4 * w] > 14 * local[4 * w:-4 * w])[0] + 4 * w
    print(path, [f'{h / sr:.3f} s ({hp[h]:.4f} contro {local[h]:.4f})' for h in hits[:12]])
