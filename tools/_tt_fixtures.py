"""生成课程表导入用的固定素材（不联网）：
  web/shots/fixtures/tt-grid.png  —— 网格课表截图（星期列 × 左侧时间行）
  web/shots/fixtures/tt-list.png  —— 清单课表截图（每行一门课，含星期与时间）
  web/shots/fixtures/tt-list.xlsx —— 清单式 Excel（带表头，另有一个说明工作表）
  web/shots/fixtures/tt-grid.xlsx —— 网格式 Excel（星期列 × 左侧时间行）
用法：python tools/_tt_fixtures.py
"""
import os

from PIL import Image, ImageDraw, ImageFont
from openpyxl import Workbook
from openpyxl.styles import Font

OUT = os.path.join('web', 'shots', 'fixtures')
os.makedirs(OUT, exist_ok=True)
FONT = 'C:/Windows/Fonts/msyh.ttc'


def font(size):
    return ImageFont.truetype(FONT, size)


def center_text(d, cx, y, text, f, fill):
    w = d.textlength(text, font=f)
    d.text((cx - w / 2, y), text, font=f, fill=fill)


# ---------- 网格课表图片 ----------
W, H = 1500, 900
img = Image.new('RGB', (W, H), (250, 249, 246))
d = ImageDraw.Draw(img)
INK = (26, 26, 24)
SOFT = (70, 70, 66)
LINE = (188, 186, 180)

left_x = 40
col_x0 = 320          # 第一个星期列的左边界
col_w = 225           # 每列宽度
row_y = [150, 330, 510, 690]
row_h = 180

# 表头
f_head = font(34)
center_text(d, left_x + 110, 60, '时间', f_head, SOFT)
for i, name in enumerate(['星期一', '星期二', '星期三', '星期四', '星期五']):
    center_text(d, col_x0 + col_w * i + col_w / 2, 60, name, f_head, INK)

# 左侧时间
f_time = font(30)
times = ['08:00-09:40', '10:00-11:40', '14:00-15:40', '16:00-17:40']
for y, t in zip(row_y, times):
    center_text(d, left_x + 110, y + 60, t, f_time, INK)

# 格子
cells = {
    (0, 0): ['高等数学', 'A101'],
    (1, 0): ['大学英语', 'B203'],
    (0, 1): ['线性代数', 'C302'],
    (2, 1): ['数据结构', 'D401'],
    (3, 2): ['操作系统', 'E502'],
    (1, 2): ['大学物理', 'F108'],
    (4, 3): ['形势与政策', 'A203'],
}
f_course = font(32)
f_room = font(26)
for (col, row), lines in cells.items():
    cx = col_x0 + col_w * col + col_w / 2
    center_text(d, cx, row_y[row] + 40, lines[0], f_course, INK)
    center_text(d, cx, row_y[row] + 96, lines[1], f_room, SOFT)

# 浅色表格线：让二值化那一步有活干，也更像真实截图
for i in range(6):
    x = col_x0 + col_w * i - (0 if i else 0)
    d.line([(x, 40), (x, row_y[-1] + row_h - 20)], fill=LINE, width=2)
d.line([(left_x, 130), (col_x0 + col_w * 5, 130)], fill=LINE, width=2)
for y in row_y:
    d.line([(left_x, y - 6), (col_x0 + col_w * 5, y - 6)], fill=LINE, width=2)

p = os.path.join(OUT, 'tt-grid.png')
img.save(p)
print(p, os.path.getsize(p), 'bytes')

# ---------- 清单课表图片 ----------
W2, H2 = 1400, 620
img2 = Image.new('RGB', (W2, H2), (250, 249, 246))
d2 = ImageDraw.Draw(img2)
f_line = font(36)
rows = [
    '高等数学 周一 08:00-09:40 A101',
    '大学英语 周三 10:00-11:40 B203',
    '数据结构 周四 14:00-15:40 D401',
]
for i, text in enumerate(rows):
    d2.text((70, 80 + i * 120), text, font=f_line, fill=INK)
p = os.path.join(OUT, 'tt-list.png')
img2.save(p)
print(p, os.path.getsize(p), 'bytes')

# ---------- 清单式 Excel ----------
wb = Workbook()
ws = wb.active
ws.title = '课程表'
ws.append(['课程名称', '星期', '开始时间', '结束时间', '地点', '周次', '教师'])
ws.append(['高等数学', '周一', '08:00', '09:40', 'A101', '1-16周', '王老师'])
ws.append(['大学英语', '周三', '10:00', '11:40', 'B203', '1-16周(单)', '李老师'])
ws.append(['数据结构', '周四', '14:00', '15:40', 'D401', '2-14周', '赵老师'])
for c in ws[1]:
    c.font = Font(bold=True)
note = wb.create_sheet('说明')
note.append(['这份表只是说明，不会被当成课程'])
p = os.path.join(OUT, 'tt-list.xlsx')
wb.save(p)
print(p, os.path.getsize(p), 'bytes')

# ---------- 网格式 Excel ----------
wb2 = Workbook()
g = wb2.active
g.title = '课表'
g.append(['时间', '星期一', '星期二', '星期三', '星期四', '星期五'])
g.append(['08:00-09:40', '高等数学\nA101', '', '大学英语\nB203', '', ''])
g.append(['10:00-11:40', '', '线性代数\nC302', '', '数据结构\nD401', ''])
g.append(['14:00-15:40', '', '', '', '', '操作系统\nE502'])
for c in g[1]:
    c.font = Font(bold=True)
p = os.path.join(OUT, 'tt-grid.xlsx')
wb2.save(p)
print(p, os.path.getsize(p), 'bytes')
