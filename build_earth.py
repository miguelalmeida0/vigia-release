"""Build the globe textures from the three-globe example images (NASA public-domain imagery).

    python3 build_earth.py <folder with earth-blue-marble.jpg, earth-night.jpg, earth-topology.png, earth-water.png>

Writes earth-day.jpg (Blue Marble, 4096 x 2048), earth-night.jpg (Black Marble lights as luminance)
and earth-relief.png (red = topography, green = water mask, 2048 x 1024). Requires Pillow.
"""
import sys
from pathlib import Path
from PIL import Image, ImageOps

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent

day = Image.open(src / "earth-blue-marble.jpg").convert("RGB").resize((4096, 2048), Image.LANCZOS)
day.save(out / "earth-day.jpg", quality=82, optimize=True, progressive=True)

# Lights are stored as luminance and tinted in the shader; stretch so the brightest cities reach white.
night = ImageOps.autocontrast(Image.open(src / "earth-night.jpg").convert("L"), cutoff=(0, 0.02))
# The source has a faint grey floor over unlit land and sea; set it to black so only lights remain.
night = night.point(lambda v: max(0, v - 20) * 255 // 235)
night.resize((4096, 2048), Image.LANCZOS).save(out / "earth-night.jpg", quality=84, optimize=True)

relief = Image.open(src / "earth-topology.png").convert("L").resize((2048, 1024), Image.LANCZOS)
water = Image.open(src / "earth-water.png").convert("L").resize((2048, 1024), Image.LANCZOS)
Image.merge("RGB", (relief, water, Image.new("L", (2048, 1024)))).save(out / "earth-relief.png", optimize=True)
print("wrote earth-day.jpg, earth-night.jpg, earth-relief.png")
