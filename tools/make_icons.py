"""Draws Shotrank's toolbar icons (pink circle, three rising white bars)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
OUT.mkdir(exist_ok=True)

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.ellipse((0, 0, S - 1, S - 1), fill=(234, 76, 137, 255))

bar_w, gap, base = 150, 70, 740
heights = [230, 360, 500]
x0 = (S - (3 * bar_w + 2 * gap)) // 2
for i, h in enumerate(heights):
    x = x0 + i * (bar_w + gap)
    d.rounded_rectangle((x, base - h, x + bar_w, base), radius=bar_w // 2, fill=(255, 255, 255, 255))

for size in (16, 32, 48, 128):
    img.resize((size, size), Image.LANCZOS).save(OUT / f"icon{size}.png")
print("icons written to", OUT)
