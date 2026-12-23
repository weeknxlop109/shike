import fs from 'node:fs';

const f = 'web/js/app.js';
let s = fs.readFileSync(f, 'utf8');
const block = fs.readFileSync('tools/_rec_block.js', 'utf8');
const done = fs.readFileSync('tools/_rec_done.js', 'utf8');
const fails = [];

function rep(name, from, to) {
  const n = s.split(from).length - 1;
  if (n !== 1) { fails.push(name + ': ' + n); return; }
  s = s.replace(from, to);
}

// 1) 状态里多两个字段
rep('state', "s.ingest = { phase: 'idle', src: 'all', step: 0, at: null, saved: false, points: [] };",
  "s.ingest = { phase: 'idle', src: 'all', step: 0, at: null, saved: false, points: [], texts: [], plan: [], real: [] };");

// 2) 选文件时把 File 留住（OCR/ASR 要读它）
rep('blob', "      thumb: '',\n    }));", "      thumb: '',\n      blob: f,\n    }));");

// 3) 「开始整理」→ 真跑识别
rep('start-real', "    if (act === 'ingStartReal') {\n      ingScan(false);\n      return;\n    }",
  "    if (act === 'ingStartReal') {\n      ingRealRun();\n      return;\n    }");

// 4) 「再扫一遍」：真实材料就重跑识别，演示才走计时
rep('again', "    if (act === 'ingAgain') {\n      ingScan(state.ingest.demo !== false);\n      return;\n    }",
  "    if (act === 'ingAgain') {\n      if (state.ingest.demo === false && (state.ingest.real || []).length) {\n        ingRealRun();\n        return;\n      }\n      ingScan(state.ingest.demo !== false);\n      return;\n    }");

// 5) 收下：把识别结果说出来
rep('accept', "        toast(photos.length ? `收下了：${photos.length} 张照片钉在 ${SK.mmss(state.scene.endMs)}` : '材料记在这一讲了，重点等转写');",
  "        const chars = (state.ingest.texts || []).reduce((n, t) => n + t.text.replace(/\\s/g, '').length, 0);\n" +
  "        toast(\n" +
  "          chars\n" +
  "            ? `收下了：认出 ${chars} 字、${(state.ingest.points || []).length} 处重点，可去「问这一讲」查`\n" +
  "            : photos.length\n" +
  "              ? `收下了：${photos.length} 张照片钉在 ${SK.mmss(state.scene.endMs)}`\n" +
  "              : '材料记在这一讲了；这份没读出文字',\n" +
  "        );");

// 6) 识别相关的一整块，插在「真实材料」段首
if (s.indexOf("  function ingRealHtml() {") < 0) fails.push('ingRealHtml anchor');
else s = s.replace("  function ingRealHtml() {", block + "  function ingRealHtml() {");

// 7) 识别后的结果页：整段换掉
const a = s.indexOf('  function ingRealDoneHtml() {');
const b = s.indexOf('  function ovlIngest() {');
if (a < 0 || b < 0 || b < a) fails.push('done splice: ' + a + ',' + b);
else s = s.slice(0, a) + done + s.slice(b);

// 8) 浮层分派：加一个「识别中」阶段
rep('dispatch', "ph === 'idle' ? ingIdleHtml() : ph === 'real' ? ingRealHtml() : ph === 'scan' ? ingScanHtml() : state.ingest.demo ? ingDoneHtml() : ingRealDoneHtml();",
  "ph === 'idle'\n        ? ingIdleHtml()\n        : ph === 'real'\n          ? ingRealHtml()\n          : ph === 'scan'\n            ? ingScanHtml()\n            : ph === 'rec'\n              ? ingRecHtml()\n              : state.ingest.demo\n                ? ingDoneHtml()\n                : ingRealDoneHtml();");

// 9) 搜索里加「照片文字 / 录音转写」两类材料
rep('index', "    state.lectures.forEach((l, i) =>", "    (state.ingest.texts || []).forEach((t, i) =>\n" +
  "      out.push({\n" +
  "        id: 'ing:' + i,\n" +
  "        kind: t.kind === '录音转写' ? '录音转写' : '照片文字',\n" +
  "        text: t.text,\n" +
  "        meta: t.name + ' · ' + (t.engine || '本机识别') + ' · 机器识的，可能有错',\n" +
  "        go: 'ingest',\n" +
  "      }),\n" +
  "    );\n" +
  "    state.lectures.forEach((l, i) =>");

// 10) 相关度权重
rep('weight', "const w = { 转写: 1, 待确认: 1.2, 记忆卡: 1.1, 待办: 0.9, 疑问: 0.9, 讲次: 0.6 }[h.kind] || 1;",
  "const w = { 转写: 1, 待确认: 1.2, 记忆卡: 1.1, 待办: 0.9, 疑问: 0.9, 讲次: 0.6, 照片文字: 1.1, 录音转写: 1.1 }[h.kind] || 1;");

// 11) 给自检留接口
rep('hooks', "      applyHandoff,\n", "      applyHandoff,\n      ingRealRun,\n      recogProbe: () => window.ShikeRecog.probe(),\n" +
  "      ingestOcr: async (url) => {\n" +
  "        const r = await fetch(url);\n" +
  "        return window.ShikeRecog.ocrBlob(await r.blob(), () => {});\n" +
  "      },\n" +
  "      ingestAsr: async (url) => {\n" +
  "        const r = await fetch(url);\n" +
  "        return window.ShikeRecog.asrBlob(await r.blob(), () => {});\n" +
  "      },\n");

// 12) 真实材料页的那句旧承诺改成真话
rep('real-note', "<p class=\"note mt-12\">这一版只做本地规则：照片按你按「整理」的时刻落位，录音只读时长；不 OCR、不转写 —— 也就不编重点。要真划重点，得把转写服务接上（见 docs/qa-design.md）。</p>",
  "<p class=\"note mt-12\">这一版会真读：照片走本机 OCR（Tesseract · 中文+英文），录音走本机听写（Vosk · 中文）；PPT / PDF 还没有解析器，只记文件名 —— 读不出来的会明说。</p>");

if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
fs.writeFileSync(f, s);
console.log('app.js patched, bytes', s.length);
