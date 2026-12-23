# 读评审报告全文（段落 + 表格），按顺序打印，保留标题层级
import sys

from docx import Document

path = r"E:\dswork\比赛评审\拾课项目体验评估报告.docx"
doc = Document(path)

body = doc.element.body
from docx.table import Table
from docx.text.paragraph import Paragraph

def blocks(d):
    for child in d.element.body.iterchildren():
        if child.tag.endswith("}p"):
            yield Paragraph(child, d)
        elif child.tag.endswith("}tbl"):
            yield Table(child, d)

n = 0
t = 0
for b in blocks(doc):
    if isinstance(b, Paragraph):
        txt = b.text.strip()
        if not txt:
            continue
        n += 1
        style = b.style.name if b.style is not None else ""
        print(f"[P{style}] {txt}")
    else:
        t += 1
        print(f"=== TABLE {t} ({len(b.rows)}x{len(b.columns)}) ===")
        for row in b.rows:
            cells = []
            for c in row.cells:
                cells.append(" ".join(p.text.strip() for p in c.paragraphs if p.text.strip()))
            print(" | ".join(cells))
        print("=== END TABLE ===")
print(f"\nparagraphs={n} tables={t}")
