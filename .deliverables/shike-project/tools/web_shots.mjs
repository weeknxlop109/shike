/**
 * 用 DevTools 协议给网页版出图：设成 411×891 / 2× 的真机口径，
 * 每个 tab 各拍一张。比 `msedge --screenshot` 可靠——那个的 --window-size
 * 不等于 CSS 视口，会把 411 的手机版式裁掉右边一截。
 *
 * 用法：node tools/web_shots.mjs [输出目录]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = resolve(process.argv[2] || 'web/shots');
const PAGE = pathToFileURL(resolve('web/index.html')).href;
const PORT = 9333;
const TABS = ['today', 'timeline', 'check', 'review', 'mine'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(path, method = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method });
  return r.json();
}

async function waitFor(fn, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch { /* 还没起来 */ }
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
    `--user-data-dir=${join(OUT, '.profile')}`,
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

  // 新版本 Chrome/Edge 要求 PUT 才能开新 target
  let target;
  try { target = await json('/json/new?about:blank', 'PUT'); } catch { target = await json('/json/new?about:blank'); }
  const targetId = target.id || target.targetId;

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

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

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 411,
    height: 891,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  for (const tab of TABS) {
    // 带一个一次性的 query 参数，让每次都是真正的整页加载：
    // 只改 hash 属于同文档导航，不会触发 loadEventFired。
    await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#${tab}` });
    await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
    events.length = 0;
    // 等字体与动画落定
    await sleep(500);
    const active = await send('Runtime.evaluate', {
      expression: `(document.querySelector('.screen.on')||{}).id || '(none)'`,
      returnByValue: true,
    });
    console.log(`${tab}: active=${active.result.value}`);
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const file = join(OUT, `${tab}.png`);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log(`${tab} -> ${file} (${Buffer.from(shot.data, 'base64').length} bytes)`);
  }

  // 顺带把滚动到底的「今天」也拍一张，检查底部导航与内容是否打架
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#today` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(500);
  await send('Runtime.evaluate', { expression: `document.querySelector('#view').scrollTop = 99999; 1`, returnByValue: true });
  await sleep(300);
  const shot2 = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  writeFileSync(join(OUT, 'today-bottom.png'), Buffer.from(shot2.data, 'base64'));
  console.log('today-bottom -> ok');

  // 桌面窗口（按本机实测的 1910×915 来拍）：用来证明「窗口再宽也是手机版式，不会被拉成整页宽」
  await send('Emulation.setDeviceMetricsOverride', { width: 1910, height: 915, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#today` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(600);
  const shotDesk = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  writeFileSync(join(OUT, 'desktop.png'), Buffer.from(shotDesk.data, 'base64'));
  console.log('desktop -> ok');
  await send('Emulation.setDeviceMetricsOverride', { width: 411, height: 891, deviceScaleFactor: 2, mobile: true });

  // 交互态也留两张：输入面板、记忆卡翻面（README 里用来解释「点了会怎样」）
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#today` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(500);
  await send('Runtime.evaluate', { expression: `document.querySelector('[data-act=capture]').click(); 1`, returnByValue: true });
  await sleep(450);
  const shotSheet = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  writeFileSync(join(OUT, 'sheet.png'), Buffer.from(shotSheet.data, 'base64'));
  console.log('sheet -> ok');

  await send('Runtime.evaluate', { expression: `document.querySelector('#sheetMask').click(); 1`, returnByValue: true });
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#review` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(500);
  await send('Runtime.evaluate', { expression: `document.querySelector('#s-review .memcard').click(); 1`, returnByValue: true });
  await sleep(700);
  const shotFlip = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  writeFileSync(join(OUT, 'review-flipped.png'), Buffer.from(shotFlip.data, 'base64'));
  console.log('review-flipped -> ok');
  // ---- 补齐的二级页：搜索 / 课程库 / 报告 / 垃圾箱 / 设置 / 夜间 ----
  const shotNow = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    writeFileSync(join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'));
    console.log(`${name} -> ok`);
  };
  const go = async (tab, setup) => {
    await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}#${tab}` });
    await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
    events.length = 0;
    await sleep(500);
    if (setup) {
      await send('Runtime.evaluate', { expression: setup, returnByValue: true });
      await sleep(450);
    }
  };

  await go('today', `document.querySelector('[data-act=ovl][data-o=ask]').click(); 1`);
  await send('Runtime.evaluate', {
    expression: `document.querySelectorAll('[data-act=askSeed]')[1].click(); (function(){var i=document.querySelector('#askInput');i.value='δ–ε 为什么要求点连续';document.querySelector('[data-act=askSend]').click();})(); 1`,
    returnByValue: true,
  });
  // 服务在线时等答案回来（约 4 秒），不在时本地材料立刻返回
  for (let i = 0; i < 100; i++) {
    const r = await send('Runtime.evaluate', {
      expression: `document.querySelectorAll('.ans-card[data-src="remote"],.ans-card[data-src="local"]').length >= 2 && !document.querySelector('.ans-card[data-src="pending"]')`,
      returnByValue: true,
    });
    if (r.result.value) break;
    await sleep(300);
  }
  await sleep(250);
  await shotNow('ask');

  await go('today', `document.querySelector('[data-act=ovl][data-o=search]').click(); (function(){var i=document.querySelector('#qInput');i.value='罗尔';i.dispatchEvent(new Event('input',{bubbles:true}));})(); 1`);
  await shotNow('search');

  await go('today', `document.querySelector('[data-act=ovl][data-o=library]').click(); 1`);
  await send('Runtime.evaluate', { expression: `document.querySelector('#ovlBody .lecrow').click(); 1`, returnByValue: true });
  await sleep(350);
  await shotNow('library');

  await go('review', `document.querySelector('[data-act=ovl][data-o=reports]').click(); 1`);
  await shotNow('reports');

  await go('check', `document.querySelector('#s-check [data-act=fail]').click(); document.querySelector('[data-act=ovl][data-o=trash]').click(); 1`);
  await shotNow('trash');

  await go('mine', `document.querySelector('[data-act=ovl][data-o=settings]').click(); 1`);
  await shotNow('settings');

  await go('mine', `document.querySelector('[data-act=ovl][data-o=settings]').click(); document.querySelector('[data-act=setTheme][data-k=night]').click(); document.querySelector('[data-act=ovlClose]').click(); 1`);
  await shotNow('night');

  // 夜间下的问这一讲：确认出处卡、输入条在深色底上不是黑底黑字
  await go('today', `document.querySelector('[data-act=ovl][data-o=ask]').click(); 1`);
  await send('Runtime.evaluate', {
    expression: `document.querySelectorAll('[data-act=askSeed]')[2].click(); 1`,
    returnByValue: true,
  });
  for (let i = 0; i < 100; i++) {
    const r = await send('Runtime.evaluate', {
      expression: `!!document.querySelector('.ans-card[data-src="remote"],.ans-card[data-src="local"]')`,
      returnByValue: true,
    });
    if (r.result.value) break;
    await sleep(300);
  }
  await sleep(300);
  await shotNow('ask-night');
  await send('Runtime.evaluate', { expression: `localStorage.removeItem('shike.prefs'); 1`, returnByValue: true });
} finally {
  try { ws && ws.close(); } catch { /* 忽略 */ }
  proc.kill();
}
