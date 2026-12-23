"""把网页五屏拼成一张横排预览图（README 与答辩材料用）。

用法：python tools\\montage.py
输出：web/shots/all.png —— 今天 / 时间轴 / 知识点 / 复习 / 我的，统一高度 1000。
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SHOTS = Path(__file__).resolve().parent.parent / "web" / "shots"
NAMES = ["today", "timeline", "check", "review-flipped", "mine"]
LABELS = ["今天", "时间轴", "知识点", "复习", "我的"]

BG = (231, 228, 221)
INK = (90, 88, 82)
GAP = 26
PAD = 30
LABEL_H = 46
H = 1000

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\simsun.ttc",
]


def load_font(size=24):
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def main():
    imgs = [Image.open(SHOTS / f"{n}.png").convert("RGB") for n in NAMES]
    scaled = []
    for im in imgs:
        w = round(im.width * H / im.height)
        scaled.append(im.resize((w, H), Image.LANCZOS))

    total_w = PAD * 2 + sum(i.width for i in scaled) + GAP * (len(scaled) - 1)
    total_h = PAD * 2 + LABEL_H + H
    canvas = Image.new("RGB", (total_w, total_h), BG)
    draw = ImageDraw.Draw(canvas)
    font = load_font(26)

    x = PAD
    for im, label in zip(scaled, LABELS):
        draw.text((x + im.width // 2, PAD + 10), label, fill=INK, font=font, anchor="ma")
        canvas.paste(im, (x, PAD + LABEL_H))
        x += im.width + GAP

    out = SHOTS / "all.png"
    canvas.save(out, optimize=True)
    print(f"wrote {out} ({total_w}x{total_h})")


if __name__ == "__main__":
    main()
