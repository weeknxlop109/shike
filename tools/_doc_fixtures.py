"""生成课件抽取用的固定素材（不联网、不依赖样例课件）：
  web/shots/fixtures/deck-sample.pptx —— 两页课件（每页一个标题 + 若干条正文）
  web/shots/fixtures/doc-sample.docx  —— 一份三段的讲义
  web/shots/fixtures/deck-empty.pptx  —— 一页没有任何文字框的课件（只有图片占位）
用法：python tools/_doc_fixtures.py
"""
import os

from docx import Document
from pptx import Presentation
from pptx.util import Inches, Pt

OUT = os.path.join('web', 'shots', 'fixtures')
os.makedirs(OUT, exist_ok=True)


def blank_slide(prs):
    return prs.slides.add_slide(prs.slide_layouts[6])


def add_line(slide, text, top, size=24):
    box = slide.shapes.add_textbox(Inches(0.8), Inches(top), Inches(8.0), Inches(0.8))
    tf = box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    run = p.add_run()
    run.text = text
    run.font.size = Pt(size)


# ---- 两页有字的课件 -------------------------------------------------------
prs = Presentation()
s1 = blank_slide(prs)
add_line(s1, '第 3 页  三个条件的逐条解释', 0.6, 32)
add_line(s1, '拉格朗日中值定理：ξ 在开区间内', 1.6)
add_line(s1, '连续性、可导性、端点值相等缺一不可', 2.6)
add_line(s1, '辅助函数 F(x) = f(x) - f(a) - (f(b)-f(a))/(b-a) * (x-a)', 3.6, 20)

s2 = blank_slide(prs)
add_line(s2, '例题：构造辅助函数', 0.6, 32)
add_line(s2, '注意：只换端点值相等这一条，不等式仍成立', 1.8)

p1 = os.path.join(OUT, 'deck-sample.pptx')
prs.save(p1)
print(p1, os.path.getsize(p1), 'bytes')

# ---- 没有文字的课件（只有一张纯色图片）------------------------------------
prs2 = Presentation()
s3 = blank_slide(prs2)
from PIL import Image  # noqa: E402

tmp = os.path.join(OUT, '_blank.png')
Image.new('RGB', (640, 360), (240, 240, 240)).save(tmp)
s3.shapes.add_picture(tmp, Inches(1.0), Inches(1.0), Inches(8.0), Inches(4.5))
os.remove(tmp)

p2 = os.path.join(OUT, 'deck-empty.pptx')
prs2.save(p2)
print(p2, os.path.getsize(p2), 'bytes')

# ---- 一份三段的讲义 -------------------------------------------------------
doc = Document()
doc.add_paragraph('第 3 页  三个条件的逐条解释')
doc.add_paragraph('拉格朗日中值定理：ξ 在开区间内')
doc.add_paragraph('连续性、可导性、端点值相等缺一不可')
p3 = os.path.join(OUT, 'doc-sample.docx')
doc.save(p3)
print(p3, os.path.getsize(p3), 'bytes')
