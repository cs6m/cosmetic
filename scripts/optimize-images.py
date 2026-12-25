from PIL import Image
from pathlib import Path

src = Path("public/images")
targets = [480, 860, 1280]
for jpg in sorted(src.glob("*.jpg")):
    image = Image.open(jpg).convert("RGB")
    print(jpg.name, image.size, jpg.stat().st_size)
    for width in targets:
        if width > image.width:
            continue
        height = round(image.height * width / image.width)
        resized = image.resize((width, height), Image.Resampling.LANCZOS)
        dest = src / f"{jpg.stem}-{width}.webp"
        resized.save(dest, "WEBP", quality=72, method=6)
        print(" ", dest.name, dest.stat().st_size, resized.size)
