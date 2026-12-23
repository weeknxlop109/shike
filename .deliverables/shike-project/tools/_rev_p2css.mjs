import fs from 'node:fs';
const f = 'web/css/shike.css';
let s = fs.readFileSync(f, 'utf8');
const rep = (from, to, name) => {
  const n = s.split(from).length - 1;
  if (n !== 1) { console.log('miss', name, n); process.exit(1); }
  s = s.replace(from, to);
};
// ① 小字对比度：11.5px 的 #8E9299 在纸白上只有 3:1，按正文 4.5:1 提上来
rep('--ink-3: #8E9299;', '--ink-3: #6F6A62;', 'ink3 paper');
rep('--ink: #EFEDE7; --ink-2: #B4B1A9; --ink-3: #83817B;', '--ink: #EFEDE7; --ink-2: #B9B6AE; --ink-3: #96938C;', 'ink3 night');
// ② 最小字号：micro 从 11.5 提到 12.5（浏览器最小可读下限之上）
rep('.micro { font-size: 11.5px;', '.micro { font-size: 12.5px;', 'micro');
if (s.split('font-size: 11.5px; color: var(--ink-2);').length - 1 >= 1) {
  s = s.split('font-size: 11.5px; color: var(--ink-2);').join('font-size: 12.5px; color: var(--ink-2);');
}
// ③ 键盘焦点：看得见、不改变布局
s += `
/* 键盘走到哪、焦点就在哪：触摸时不出框，键盘才出 */
:where(button, input, textarea, [tabindex]):focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 2px;
  border-radius: 10px;
}
/* 搜索命中 */
mark[data-hl] { background: color-mix(in srgb, var(--blue) 18%, transparent); color: inherit; border-radius: 4px; padding: 0 1px; }
/* 「再展开」按钮不抢「现在做什么」的注意力 */
[data-act="railMore"] { justify-content: center; }
`;
fs.writeFileSync(f, s);
console.log('css patched');
