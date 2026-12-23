"""生成两张识别用的固定素材（不联网、不依赖样例图片）：
  web/shots/fixtures/ocr-board.png —— 一块板书（深字浅底），用来验 OCR 真能认字
用法：python tools/_rec_fixtures.py
"""
import os

from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join('web', 'shots', 'fixtures')
os.makedirs(OUT, exist_ok=True)

W, H = 1240, 900
img = Image.new('RGB', (W, H), (246, 243, 236))
d = ImageDraw.Draw(img)

FONT = 'C:/Windows/Fonts/msyh.ttc'


def font(size):
    return ImageFont.truetype(FONT, size)


lines = [
    ('第 3 页  三个条件的逐条解释', 44, 74, (30, 30, 28)),
    ('ξ 在开区间', 54, 170, (24, 62, 120)),
    ('连续性 可导性 端点值相等', 38, 270, (34, 34, 32)),
    ('拉格朗日中值定理', 48, 360, (22, 22, 20)),
    ('辅助函数 F(x) = f(x) - f(a) - (f(b)-f(a))/(b-a) * (x-a)', 30, 460, (40, 40, 38)),
    ('例题 1：构造辅助函数', 36, 540, (28, 28, 26)),
    ('例题 2：柯西的参数曲线', 36, 610, (28, 28, 26)),
    ('注意：只换端点值相等这一条，不等式仍成立', 30, 690, (110, 40, 30)),
]
for text, size, y, color in lines:
    d.text((80, y), text, font=font(size), fill=color)

# 一点点纸面质感：不是滤镜，只是让二值化那一步有活干
px = img.load()
for y in range(0, H, 3):
    for x in range(0, W, 3):
        r, g, b = px[x, y]
        k = ((x * 7 + y * 13) % 9) - 4
        px[x, y] = (max(0, min(255, r + k)), max(0, min(255, g + k)), max(0, min(255, b + k)))

p = os.path.join(OUT, 'ocr-board.png')
img.save(p)
print(p, os.path.getsize(p), 'bytes')
