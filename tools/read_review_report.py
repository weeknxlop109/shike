from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P

path = r"E:\dswork\比赛评审\拾课项目体验评估报告.docx"
output = r"docs/review-report-extracted.txt"
document = Document(path)
body = document.element.body
lines = []
paragraph_index = 0
table_index = 0
for child in body.iterchildren():
    if isinstance(child, CT_P):
        paragraph = Paragraph(child, document)
        text = paragraph.text.strip()
        if text:
            lines.append(f"P{paragraph_index}: {text}")
        paragraph_index += 1
    elif isinstance(child, CT_Tbl):
        table = Table(child, document)
        lines.append(f"TABLE {table_index}:")
        for row_index, row in enumerate(table.rows):
            cells = [cell.text.replace("\n", " / ") for cell in row.cells]
            lines.append(f"  R{row_index}: " + " | ".join(cells))
        table_index += 1
with open(output, "w", encoding="utf-8") as target:
    target.write("\n".join(lines))
print(f"Wrote UTF-8 extraction to {output}")
