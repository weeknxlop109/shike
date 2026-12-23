/**
 * AI 导入流程截图：拖放页 → 正在整理 → 整理结果 → 收下后的今天。
 * 用法：node tools/web_shots_ingest.mjs [输出目录]
 * 页面从拾课固定端口 http://127.0.0.1:8791/ 加载；服务没开时脚本会启动，结束后只关自己启动的那个。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ensureShikeServer } from './shike_server.mjs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = resolve(process.argv[2] || 'web/shots');
const server = await ensureShikeServer();
const PAGE = `${server.base}/index.html`;
const PORT = 9346;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(path, method = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method });
  return r.json();
}

async function waitFor(fn, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* 还没起来 */
    }
    await sleep(150);
  }
  throw new Error('等待超时');
}

mkdirSync(OUT, { recursive: true });

const proc = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${join(OUT, '.profile-ingest')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    '--allow-file-access-from-files',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  await waitFor(() => json('/json/version'));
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
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) {
      events.push(msg.method);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJs = (expression) => send('Runtime.evaluate', { expression, returnByValue: true });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 411, height: 891, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'));
    console.log(`${name} -> ok`);
  };

  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#today` });
  await waitFor(() => events.includes('Page.loadEventFired'), 10000);
  await sleep(500);

  await evalJs(`window.__shike.openOverlay('ingest'); 1`);
  await sleep(400);
  await shot('ingest');

  await evalJs(`document.querySelector('[data-act=ingStart]').click(); 1`);
  await sleep(1100);
  await shot('ingest-scan');

  await evalJs(`window.__shike.ingFinish(); 1`);
  await sleep(500);
  await shot('ingest-done');

  // 滚到底：确认「今天已经替你排好」与「收下」能摸到
  await evalJs(`document.querySelector('#ovlBody').scrollTop = 99999; 1`);
  await sleep(350);
  await shot('ingest-plan');

  await evalJs(`document.querySelector('[data-act=ingAccept]').click(); 1`);
  await sleep(600);
  await shot('today-after');
} finally {
  try {
    ws && ws.close();
  } catch {
    /* 忽略 */
  }
  proc.kill();
  server.stop();
}
