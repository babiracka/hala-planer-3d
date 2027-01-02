"""Draws the pictures of build-far-map.mjs: reads its job file, writes {mpp}_{east}_{south}.webp."""
import json
import os
import sys

from PIL import Image, ImageDraw

OVER = 4  # drawn this many times larger, then averaged

with open(sys.argv[1], encoding="utf8") as jobs:
    head = json.loads(next(jobs))
    px, (fine, coarse), land, out = head["px"], head["mpp"], head["land"], head["out"]
    size = px * fine
    ratio = coarse // fine
    far = {}
    for line in jobs:
        job = json.loads(line)
        i, j = map(int, job["key"].split("_"))
        k = OVER / fine
        big = Image.new("RGB", (px * OVER, px * OVER), land)
        draw = ImageDraw.Draw(big)
        for layer, _, color, width, flat in job["items"]:
            pts = [((flat[n] - i * size) * k, (flat[n + 1] - j * size) * k) for n in range(0, len(flat), 2)]
            if layer == 1:
                draw.line(pts, fill=color, width=max(2, round(width * k)), joint="curve")
            elif len(pts) > 2:
                draw.polygon(pts, fill=color)
        img = big.resize((px, px), Image.BOX)
        img.save(os.path.join(out, f"{fine}_{i}_{j}.webp"), quality=72, method=6)
        key = (i // ratio, j // ratio)
        if key not in far:
            far[key] = Image.new("RGB", (px, px), land)
        part = px // ratio
        far[key].paste(img.resize((part, part), Image.BOX), ((i % ratio) * part, (j % ratio) * part))
    for (i, j), img in far.items():
        img.save(os.path.join(out, f"{coarse}_{i}_{j}.webp"), quality=78, method=6)
