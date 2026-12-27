#!/bin/sh
# Riunisce i fotogrammi di una cartella in un solo foglio: sh tools/shots/sheet.sh shots/nvidia foglio.jpg nome1 nome2 …
dir=$1; out=$2; shift 2
python3 - "$dir" "$out" "$@" <<'P'
import sys
from PIL import Image
d, out, names = sys.argv[1], sys.argv[2], sys.argv[3:]
w, h = 960, 540
s = Image.new('RGB', (w * 2, h * ((len(names) + 1) // 2)))
for i, n in enumerate(names):
    s.paste(Image.open(f'{d}/{n}.jpg').resize((w, h), Image.LANCZOS), (i % 2 * w, i // 2 * h))
s.save(out, quality=88)
P
