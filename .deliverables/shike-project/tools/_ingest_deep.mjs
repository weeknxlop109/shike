import { readFileSync, writeFileSync } from 'node:fs';
const f = 'web/js/app.js';
let s = readFileSync(f, 'utf8');
if (s.includes("want === 'ingest'")) {
  console.log('already');
  process.exit(0);
}
const a = 'if (VIEWS[want]) state.tab = want;\n\n    render();';
const b =
  "if (VIEWS[want]) state.tab = want;\n\n    render();\n" +
  "    // #ingest 直达：链接直接落在导入页，不用先找到入口\n" +
  "    if (want === 'ingest') openOverlay('ingest');";
if (!s.includes(a)) {
  console.error('MISS boot anchor');
  process.exit(1);
}
writeFileSync(f, s.replace(a, b), 'utf8');
console.log('deep link added');
