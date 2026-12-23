// 「AI 导入」再提一档：今天页右上角加一个 + 图标；支持 #ingest 直达链接
import { readFileSync, writeFileSync } from 'node:fs';
const f = 'web/js/app.js';
let s = readFileSync(f, 'utf8');
let n = 0;

// 1) 右上角图标行：加 + （AI 导入）
const iconRow = `<button class="iconbtn" data-act="ovl" data-o="ask" aria-label="问这一讲">\${icon('spark')}</button>`;
const iconRowNew = `<button class="iconbtn blue" data-act="ovl" data-o="ingest" aria-label="AI 导入">\${icon('plus')}</button>
          ${iconRow}`;
if (s.includes(iconRow) && !s.includes('aria-label="AI 导入"')) {
  s = s.replace(iconRow, iconRowNew);
  n++;
}

// 2) #ingest 直达：打开页面就是导入页（发给别人链接也能直开）
const bootAnchor = `    if (VIEWS[want]) state.tab = want;
    render();`;
const bootNew = `    if (VIEWS[want]) state.tab = want;
    render();
    // \${QA_HOME}/#ingest：链接直接落在导入页，不用先找到入口
    if (want === 'ingest') openOverlay('ingest');`;
if (s.includes(bootAnchor) && !s.includes("want === 'ingest'")) {
  s = s.replace(bootAnchor, bootNew);
  n++;
}
writeFileSync(f, s, 'utf8');
console.log('patched', n, '/2');
