// 自检补两条：今天页右上角 + 图标、#ingest 直达能打开
import { readFileSync, writeFileSync } from 'node:fs';
const f = 'tools/web_check.mjs';
let s = readFileSync(f, 'utf8');
if (s.includes('右上角有 AI 导入入口')) {
  console.log('already');
  process.exit(0);
}
const a = "  check('今天页也能直接进 AI 导入（不用先找到「我的」）', hasTodayIngest === true);";
if (!s.includes(a)) {
  console.error('MISS anchor');
  process.exit(1);
}
const b =
  a +
  "\n  const headerIngest = await evalJS(\n" +
  "    `!!document.querySelector('#s-today .iconbtn[aria-label=\"AI 导入\"]')`,\n" +
  '  );\n' +
  "  check('今天页右上角有 + 图标（AI 导入）', headerIngest === true);\n" +
  "  await goto(PAGE + '/#ingest');\n" +
  "  const deepOpen = await evalJS(\n" +
  '    `!!(window.__shike && window.__shike.state.overlay === "ingest")`,\n' +
  '  );\n' +
  "  check('链接 #ingest 直达导入页', deepOpen === true);\n" +
  "  await evalJS(`window.__shike.closeOverlay()`);\n" +
  "  await nav('today');";
writeFileSync(f, s.replace(a, b), 'utf8');
console.log('2 assertions added');
