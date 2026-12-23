import fs from 'node:fs';

const hex = (h) => {
  const v = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
};
const lin = (c) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
const ratio = (a, b) => {
  const la = lum(hex(a));
  const lb = lum(hex(b));
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
};

const pairs = [
  ['纸白 · 正文', '#1E2024', '#F7F5EF', 4.5],
  ['纸白 · 次要', '#5B6069', '#F7F5EF', 4.5],
  ['纸白 · 小字', '#6F6A62', '#F7F5EF', 4.5],
  ['纸白 · 小字在卡上', '#6F6A62', '#FFFDF8', 4.5],
  ['夜间 · 正文', '#EFEDE7', '#15171A', 4.5],
  ['夜间 · 次要', '#B9B6AE', '#15171A', 4.5],
  ['夜间 · 小字', '#96938C', '#15171A', 4.5],
  ['纸白 · 主按钮字', '#F9F7F1', '#1F2126', 4.5],
];
const rows = pairs.map(([name, fg, bg, need]) => {
  const r = ratio(fg, bg);
  return { name, fg, bg, need, ratio: r.toFixed(2), pass: r >= need };
});
for (const r of rows) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}  ${r.fg} on ${r.bg} = ${r.ratio}:1 (需要 ${r.need})`);
fs.writeFileSync('docs/contrast-check.txt', rows.map((r) => `${r.pass ? 'PASS' : 'FAIL'}\t${r.name}\t${r.fg} on ${r.bg}\t${r.ratio}:1\tneed ${r.need}`).join('\n') + '\n');
console.log('wrote docs/contrast-check.txt');
