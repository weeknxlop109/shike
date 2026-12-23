# 把评审报告正文（段落+表格）导出为 UTF-8 文本，供 read 工具查看
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

path = r"E:\dswork\比赛评审\拾课项目体验评估报告.docx"
out = r"E:\dswork\AI+学习力\docs\review-report.txt"
doc = Document(path)

lines = []
t = 0
for child in doc.element.body.iterchildren():
    if child.tag.endswith("}p"):
        p = Paragraph(child, doc)
        txt = p.text.strip()
        if txt:
            style = p.style.name if p.style is not None else ""
            lines.append(f"[{style}] {txt}")
    elif child.tag.endswith("}tbl"):
        t += 1
        tb = Table(child, doc)
        lines.append(f"=== TABLE {t} ({len(tb.rows)}x{len(tb.columns)}) ===")
        for row in tb.rows:
            cells = [" ".join(x.text.strip() for x in c.paragraphs if x.text.strip()) for c in row.cells]
            lines.append(" | ".join(cells))
        lines.append("=== END TABLE ===")

with open(out, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print(f"wrote {out} lines={len(lines)}")
