import { readFileSync, writeFileSync } from 'node:fs';
const f = 'tools/web_check.mjs';
let s = readFileSync(f, 'utf8');
const a = "  await goto(PAGE + '/#ingest');\n";
if (!s.includes(a)) {
  console.log(s.includes('#ingest') ? 'no goto line; check manually' : 'missing');
  process.exit(s.includes('#ingest') ? 0 : 1);
}
const b =
  '  loaded = false;\n' +
  '  await send("Page.navigate", { url: `${PAGE}#ingest` });\n' +
  '  for (let i = 0; i < 80 && !loaded; i++) await sleep(100);\n' +
  '  await sleep(500);\n';
writeFileSync(f, s.replace(a, b), 'utf8');
console.log('deep-link step fixed');
