import sys
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from docx.oxml.ns import qn

path = r"E:\dswork\比赛\拾课-第二十届全国大学生软件创新大赛-项目计划书.docx"
doc = Document(path)
body = doc.element.body
out = []
for child in body.iterchildren():
    if child.tag == qn('w:p'):
        p = Paragraph(child, doc)
        txt = p.text.strip()
        if txt:
            out.append(f"[{p.style.name}] {txt}")
    elif child.tag == qn('w:tbl'):
        t = Table(child, doc)
        out.append("<<TABLE>>")
        for row in t.rows:
            cells = [c.text.strip().replace("\n", " / ") for c in row.cells]
            out.append(" | ".join(cells))
        out.append("<<END TABLE>>")
print("\n".join(out))