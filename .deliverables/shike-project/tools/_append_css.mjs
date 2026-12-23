import fs from 'node:fs';
const css = `
/* 真拍的照片：预览与时间轴共用尺寸，别撑破手机框 */
.photo-prev{display:block;width:100%;max-height:180px;object-fit:cover;border-radius:12px;border:1px solid var(--line)}
.photo-prev[hidden]{display:none}
.rail-thumb{display:block;width:100%;height:120px;object-fit:cover;border-radius:10px;border:1px solid var(--line);filter:saturate(.92)}
`;
const f = 'web/css/shike.css';
let s = fs.readFileSync(f, 'utf8');
if (!s.includes('.rail-thumb')) {
  fs.writeFileSync(f, s.replace(/\s*$/, '\n') + css);
  console.log('appended');
} else console.log('already there');
