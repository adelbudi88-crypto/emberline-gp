#!/usr/bin/env bash
# Capture the 4 judging screenshots of Emberline GP and measure them.
# Dossier method: PIL, most-common background colour, downscale 320x180,
# pixels differing >25 from the background colour count as non-background.
set -euo pipefail
cd "$(dirname "$0")"
CHROME="$HOME/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
mkdir -p screenshots /tmp/emberline-shots
# Fail loudly if the dev server is down: a refused connection screenshots a
# blank error page and the script must not silently ship it.
curl -sf --max-time 3 http://localhost:8080/index.html > /dev/null || { echo "ERROR: dev server not up on :8080 — start: node serve.ts --port 8080" >&2; exit 1; }
for spec in "1-cover.jpg:cover:1" "2-escalation.jpg:escalation:2" "3-garage.jpg:garage:3" "4-over.jpg:over:4"; do
  name="${spec%%:*}"; rest="${spec#*:}"; shot="${rest%%:*}"; seed="${rest##*:}"
  "$CHROME" --headless=new --disable-gpu --no-sandbox \
    --screenshot="/tmp/emberline-shots/$shot.png" --window-size=1280,720 --timeout=15000 \
    "http://localhost:8080/?shot=$shot&seed=$seed" 2>/tmp/emberline-shots/chrome-$shot.log
  test -s "/tmp/emberline-shots/$shot.png" || { echo "ERROR: no screenshot for $shot (see /tmp/emberline-shots/chrome-$shot.log)" >&2; exit 1; }
  echo "captured $shot (seed $seed)"
done
python3 - <<'PYEOF'
import os
from PIL import Image
from collections import Counter

def measure(png_path):
    im = Image.open(png_path).convert('RGB')
    small = im.resize((320, 180))
    px = list(small.getdata())
    bg = Counter(px).most_common(1)[0][0]
    n = sum(1 for (r, g, b) in px
            if max(abs(r - bg[0]), abs(g - bg[1]), abs(b - bg[2])) > 25)
    density = 100.0 * n / len(px)
    colors = len(set(im.getdata()))
    return density, colors, bg

for name, shot in [('1-cover.jpg', 'cover'), ('2-escalation.jpg', 'escalation'),
                   ('3-garage.jpg', 'garage'), ('4-over.jpg', 'over')]:
    png = Image.open(f'/tmp/emberline-shots/{shot}.png').convert('RGB')
    out = f'screenshots/{name}'
    q = 88
    while True:
        png.save(out, 'JPEG', quality=q, optimize=True)
        size = os.path.getsize(out)
        if size <= 262144 or q <= 40:
            break
        q -= 8
    d, colors, bg = measure(f'/tmp/emberline-shots/{shot}.png')
    print(f'{name}: {size} bytes (quality {q}), density {d:.1f}% non-bg, '
          f'unique colors {colors}, bg {bg}, {png.size[0]}x{png.size[1]}')
PYEOF
