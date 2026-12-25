#!/usr/bin/env python3
"""Compose the README hero from the SVG layout contract and matched-background subject."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "readme" / "source"
OUT = ROOT / "assets" / "readme" / "hero.png"

WIDTH, HEIGHT = 2400, 880
BG = (11, 18, 32)


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" if bold else "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJKsc-Bold.otf" if bold else "/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc" if bold else "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size, index=0)
    raise SystemExit("No CJK font found")


def main() -> None:
    canvas = Image.new("RGB", (WIDTH, HEIGHT), BG)
    subject = Image.open(SOURCE / "hero-subject.jpg").convert("RGB")
    subject = subject.resize((980, 980), Image.Resampling.LANCZOS)
    # Keep the workbench on the right and let the matched dark field blend into the canvas.
    canvas.paste(subject, (1420, -50))

    fade = Image.new("L", (WIDTH, HEIGHT), 0)
    fade_draw = ImageDraw.Draw(fade)
    for x in range(WIDTH):
        if x < 980:
            alpha = 255
        elif x < 1480:
            alpha = int(255 * (1 - (x - 980) / 500))
        else:
            alpha = 0
        fade_draw.line([(x, 0), (x, HEIGHT)], fill=alpha)
    overlay = Image.new("RGB", (WIDTH, HEIGHT), BG)
    canvas = Image.composite(overlay, canvas, fade)

    draw = ImageDraw.Draw(canvas)
    draw.text((128, 150), "本地处理  ·  NAS 采集", font=font(34), fill=(251, 191, 36))
    draw.text((128, 230), "Almighty Lite", font=font(96, bold=True), fill=(248, 250, 252))
    draw.text((128, 350), "拾光工作台", font=font(68, bold=True), fill=(248, 250, 252))
    draw.text(
        (128, 460),
        "27 个工具，把图像、PDF、文本和媒体采集收进一处。",
        font=font(40),
        fill=(203, 213, 225),
    )

    pills = [("图像", 128), ("PDF", 308), ("文本", 488), ("媒体", 668)]
    label_font = font(30)
    for label, x in pills:
        draw.rounded_rectangle((x, 560, x + 156, 632), radius=36, fill=(17, 24, 39), outline=(51, 65, 85), width=2)
        bbox = draw.textbbox((0, 0), label, font=label_font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text((x + (156 - tw) / 2, 560 + (72 - th) / 2 - 4), label, font=label_font, fill=(226, 232, 240))

    canvas = canvas.filter(ImageFilter.UnsharpMask(radius=1.2, percent=80, threshold=2))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(OUT, "PNG", optimize=True)
    print(f"wrote {OUT} {canvas.size}")


if __name__ == "__main__":
    main()
