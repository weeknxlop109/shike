/**
 * 「真识别」两张图：选了两份材料（板书照片 + 一句中文录音）→ 识别完的结果页。
 * 用的是 web/shots/fixtures 下随项目生成的两个固定素材，跑在本机 WASM 上。
 * 用法：node tools/web_shots_rec.mjs [输出目录]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = resolve(process.argv[2] || 'web/shots');
const PORT = 9348;
const APP = 8801;
const BASE = `http://127.0.0.1:${APP}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });

const service = spawn(process.execPath, [resolve('tools/qa_service.mjs')], {
  env: { ...process.env, SHIKE_QA_MOCK: '1', PORT: String(APP) },
  stdio: 'ignore',
});

async function json(p, m = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m });
  return r.json();
}

const proc = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${join(OUT, '.profile-recshot')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  for (let i = 0; i < 80; i++) {
    try {
      await json('/json/version');
      break;
    } catch {
      await sleep(150);
    }
  }
  let target;
  try {
    target = await json('/json/new?about:blank', 'PUT');
  } catch {
    target = await json('/json/new?about:blank');
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 411, height: 891, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'));
    console.log(`${name} -> ok`);
  };

  await send('Page.navigate', { url: `${BASE}/index.html?s=${Date.now()}#today` });
  await sleep(1500);

  await evalJS(`__shike.ingestFromUrls(['/shots/fixtures/ocr-board.png', '/shots/fixtures/asr-phrase.wav'])`);
  await sleep(500);
  await shot('ingest-real');

  await evalJS(`document.querySelector('[data-act=ingStartReal]').click(); 1`);
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if ((await evalJS('__shike.state.ingest.phase')) === 'done') break;
  }
  await sleep(400);
  await shot('ingest-real-done');

  await evalJS(`document.querySelector('#ovlBody').scrollTop = 99999; 1`);
  await sleep(300);
  await shot('ingest-real-plan');

  /* 只导一份课件：读得出正文、出处写「课件」，不误报「照片太糊或太暗」 */
  await evalJS(`__shike.ingestFromUrls(['/shots/fixtures/deck-sample.pptx'])`);
  await sleep(500);
  await shot('ingest-deck');
  await evalJS(`document.querySelector('[data-act=ingStartReal]').click(); 1`);
  for (let i = 0; i < 60; i++) {
    await sleep(300);
    if ((await evalJS('__shike.state.ingest.phase')) === 'done') break;
  }
  await sleep(400);
  await shot('ingest-deck-done');

  /* 混合：一份读得出的课件 + 一份读不出的 PDF → 逐份写清原因 */
  await evalJS(`(async () => {
    const png = await (await fetch('/shots/fixtures/ocr-board.png')).blob();
    const pptx = await (await fetch('/shots/fixtures/deck-sample.pptx')).blob();
    __shike.ingestRealList([
      { name: '第3讲课件.pptx', kind: 'ppt', blob: new File([pptx], '第3讲课件.pptx') },
      { name: '补充讲义.pdf', kind: 'ppt', blob: new File([png], '补充讲义.pdf') },
    ]);
    __shike.ingRealRun();
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 200));
      if (__shike.state.ingest.phase === 'done') break;
    }
    return 1;
  })()`);
  await sleep(400);
  await shot('ingest-deck-mixed');
} finally {
  try {
    ws && ws.close();
  } catch {
    /* 忽略 */
  }
  proc.kill();
  service.kill();
}
