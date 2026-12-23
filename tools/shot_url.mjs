/**
 * 拍任意 URL 的整页截图（用来验收「127.0.0.1:8791 打开的是不是拾课」）。
 * 用法：node tools/shot_url.mjs http://127.0.0.1:8791/ out.png [宽] [高]
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const URL_ = process.argv[2] || 'http://127.0.0.1:8791/';
const OUT = resolve(process.argv[3] || 'web/shots/live.png');
const W = Number(process.argv[4] || 1440);
const H = Number(process.argv[5] || 900);
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9347;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p, m = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m })).json();

const proc = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${join(resolve('web/shots'), '.profile-url')}`,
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
  for (let i = 0; i < 60; i++) {
    try {
      await json('/json/version');
      break;
    } catch {
      await sleep(200);
    }
  }
  let t;
  try {
    t = await json('/json/new?about:blank', 'PUT');
  } catch {
    t = await json('/json/new?about:blank');
  }
  ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_ });
  await sleep(1500);
  const title = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
  console.log('title:', title.result.value);
  const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('->', OUT);
} finally {
  try {
    ws && ws.close();
  } catch {
    /* 忽略 */
  }
  proc.kill();
}
