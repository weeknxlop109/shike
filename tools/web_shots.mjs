/**
 * 用 DevTools 协议给网页版出图：设成 411×891 / 2× 的真机口径，
 * 每个 tab 各拍一张。比 `msedge --screenshot` 可靠——那个的 --window-size
 * 不等于 CSS 视口，会把 411 的手机版式裁掉右边一截。
 *
 * 用法：node tools/web_shots.mjs [输出目录]
 * 页面统一从拾课固定端口 http://127.0.0.1:8791/ 加载；服务没开时脚本会启动，结束后只关自己启动的那个。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ensureShikeServer } from './shike_server.mjs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = resolve(process.argv[2] || 'web/shots');
const server = await ensureShikeServer();
const PAGE = `${server.base}/index.html`;
const PORT = Number(process.env.WEB_SHOTS_PORT || 9333);
const ATTACH = process.env.WEB_SHOTS_ATTACH === '1';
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
    '--disable-crash-reporter',
    '--disable-breakpad',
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

  const evalJS = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Runtime.evaluate failed');
    }
    return result.result?.value;
  };

  const assertState = async (name, expression) => {
    const value = await evalJS(expression);
    if (!value) throw new Error(`截图前状态断言失败：${name}`);
    return value;
  };

  const DOC_TITLE = '拾课 · 现场听，回来对';
  const pageTitle = async () => evalJS('document.title');
  const shotRecords = new Map();
  const capture = async (name, { state, title } = {}) => {
    if (state) await assertState(`${name} 主屏/弹层`, state);
    if (title) {
      const actual = await evalJS(title.expression);
      if (actual !== title.expected) {
        throw new Error(`截图前标题断言失败：${name} 期望「${title.expected}」，实际「${actual}」`);
      }
    }
    const documentTitle = await pageTitle();
    if (documentTitle !== DOC_TITLE) throw new Error(`页面标题异常：${documentTitle}`);
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const bytes = Buffer.from(shot.data, 'base64');
    writeFileSync(join(OUT, `${name}.png`), bytes);
    shotRecords.set(name, { bytes, documentTitle, title: title?.expected || null });
    return bytes;
  };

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
    await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&reset=1#${tab}` });
    await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
    events.length = 0;
    // 等字体与动画落定
    await sleep(500);
    const active = await evalJS(`(document.querySelector('.screen.on')||{}).id || '(none)'`);
    await assertState(`${tab} 主屏`, `document.querySelector('#s-${tab}.on')`);
    console.log(`${tab}: active=${active}`);
    await sleep(300);
    const bytes = await capture(tab);
    console.log(`${tab} -> ${join(OUT, `${tab}.png`)} (${bytes.length} bytes)`);
  }

  // 顺带把滚动到底的「今天」也拍一张，检查底部导航与内容是否打架
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&reset=1#today` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(500);
  await evalJS(`document.querySelector('#view').scrollTop = 99999; 1`);
  await sleep(300);
  await capture('today-bottom', { state: `document.querySelector('#s-today.on')` });
  console.log('today-bottom -> ok');

  // 桌面窗口（按本机实测的 1910×915 来拍）：用来证明「窗口再宽也是手机版式，不会被拉成整页宽」
  await send('Emulation.setDeviceMetricsOverride', { width: 1910, height: 915, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&reset=1#today` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(600);
  await capture('desktop', { state: `document.querySelector('#s-today.on')` });
  console.log('desktop -> ok');
  await send('Emulation.setDeviceMetricsOverride', { width: 411, height: 891, deviceScaleFactor: 2, mobile: true });

  // 交互态也留两张：输入面板、记忆卡翻面（README 里用来解释「点了会怎样」）
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&reset=1#today` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(500);
  await evalJS(`(function(){var e=document.querySelector('.fab[data-act="insert"]'); if(!e) throw new Error('缺少记一条按钮'); e.click(); return 1;})()`);
  await sleep(450);
  await capture('sheet', {
    state: `document.querySelector('#s-today.on') && document.querySelector('#sheetMask.on') && /上课堂/.test(document.querySelector('#sheetBody')?.textContent || '')`,
  });
  console.log('sheet -> ok');

  await evalJS(`(function(){var e=document.querySelector('#sheetMask'); if(!e) throw new Error('缺少课堂输入面板'); e.click(); return 1;})()`);
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&reset=1#review` });
  await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
  events.length = 0;
  await sleep(500);
  await evalJS(`(function(){var e=document.querySelector('#s-review .memcard'); if(!e) throw new Error('缺少复习卡'); e.click(); return 1;})()`);
  await sleep(700);
  await capture('review-flipped', { state: `document.querySelector('#s-review.on .memcard.flipped')` });
  console.log('review-flipped -> ok');
  // ---- 补齐的二级页：搜索 / 课程库 / 报告 / 垃圾箱 / 设置 / 夜间 ----
  const shotNow = async (name, opts) => {
    await capture(name, opts);
    console.log(`${name} -> ok`);
  };
  const go = async (tab, setup) => {
    await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&reset=1#${tab}` });
    await waitFor(() => events.filter((e) => e === 'Page.loadEventFired').length > 0, 10000);
    events.length = 0;
    await sleep(500);
    if (setup) {
      await evalJS(setup);
      await sleep(450);
    }
  };

  await go('today', `document.querySelector('[data-act="ovl"][data-o="ask"]').click(); 1`);
  await evalJS(`document.querySelectorAll('[data-act="askSeed"]')[1].click(); (function(){var i=document.querySelector('#askInput');i.value='δ–ε 为什么要求点连续';document.querySelector('[data-act="askSend"]').click();})(); 1`);
  // 服务在线时等答案回来（约 4 秒），不在时本地材料立刻返回
  for (let i = 0; i < 100; i++) {
    const ready = await evalJS(`document.querySelectorAll('.ans-card[data-src="remote"],.ans-card[data-src="local"]').length >= 2 && !document.querySelector('.ans-card[data-src="pending"]')`);
    if (ready) break;
    await sleep(300);
  }
  await sleep(250);
  await shotNow('ask', {
    state: `document.querySelector('#s-today.on') && document.querySelector('#ovl.on')`,
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '问这一讲' },
  });

  await go('today', `document.querySelector('[data-act="ovl"][data-o="search"]').click(); (function(){var i=document.querySelector('#qInput');i.value='罗尔';i.dispatchEvent(new Event('input',{bubbles:true}));})(); 1`);
  await shotNow('search', {
    state: `document.querySelector('#s-today.on') && document.querySelector('#ovl.on')`,
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '搜索' },
  });

  await go('today', `document.querySelector('#s-today [data-act="ovl"][data-o="library"]').click(); 1`);
  await evalJS(`(function(){var e=document.querySelector('#ovlBody .lecrow'); if(!e) throw new Error('课程库没有讲次'); e.click(); return 1;})()`);
  await sleep(350);
  await shotNow('library', {
    state: `document.querySelector('#s-today.on') && document.querySelector('#ovl.on') && document.querySelector('#ovlBody .lecrow[aria-expanded="true"]')`,
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '课程库' },
  });

  await go('mine', `document.querySelector('#s-mine [data-act="ovl"][data-o="reports"]').click(); 1`);
  await shotNow('reports', {
    state: `document.querySelector('#s-mine.on') && document.querySelector('#ovl.on') && document.querySelector('#ovlBody .rrow')`,
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '这一讲的报告' },
  });

  await go('mine', `window.__shike.openOverlay('trash'); 1`);
  await shotNow('trash', {
    state: `document.querySelector('#s-mine.on') && document.querySelector('#ovl.on')`, 
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '垃圾箱' },
  });

  await go('mine', `document.querySelector('[data-act="ovl"][data-o="settings"]').click(); 1`);
  await shotNow('settings', {
    state: `document.querySelector('#s-mine.on') && document.querySelector('#ovl.on')`,
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '设置' },
  });

  await go('mine', `document.querySelector('[data-act="ovl"][data-o="settings"]').click(); document.querySelector('[data-act="setTheme"][data-k="night"]').click(); document.querySelector('[data-act="ovlClose"]').click(); 1`);
  await shotNow('night', { state: `document.querySelector('#s-mine.on') && document.querySelector('.phone[data-theme="night"]')` });

  // 夜间下的问这一讲：确认出处卡、输入条在深色底上不是黑底黑字
  await go('today', `document.querySelector('[data-act="ovl"][data-o="ask"]').click(); 1`);
  await evalJS(`document.querySelectorAll('[data-act="askSeed"]')[2].click(); 1`);
  for (let i = 0; i < 100; i++) {
    const ready = await evalJS(`!!document.querySelector('.ans-card[data-src="remote"],.ans-card[data-src="local"]')`);
    if (ready) break;
    await sleep(300);
  }
  await sleep(300);
  await shotNow('ask-night', {
    state: `document.querySelector('#s-today.on') && document.querySelector('#ovl.on') && document.querySelector('.phone[data-theme="night"]')`,
    title: { expression: `document.querySelector('#ovlHead .ttl')?.textContent.trim()`, expected: '问这一讲' },
  });

  // 末尾回归自检：每个目标文件都必须是独立、非空 PNG，标题应保持页面标题；sheet 不能复用 today。
  const expectedShots = ['today', 'timeline', 'check', 'review', 'mine', 'today-bottom', 'desktop', 'sheet', 'review-flipped', 'ask', 'search', 'library', 'reports', 'trash', 'settings', 'night', 'ask-night'];
  for (const name of expectedShots) {
    const file = join(OUT, `${name}.png`);
    const bytes = readFileSync(file);
    if (bytes.length < 1000 || bytes.readUInt8(0) !== 0x89 || bytes.toString('ascii', 1, 4) !== 'PNG') {
      throw new Error(`截图文件自检失败：${file} 不是有效 PNG（${bytes.length} bytes）`);
    }
    const record = shotRecords.get(name);
    if (!record || record.documentTitle !== DOC_TITLE) throw new Error(`截图标题自检失败：${name}`);
    console.log(`self-check ${name}: PNG ${bytes.length} bytes · title=${record.documentTitle}`);
  }
  const todayHash = createHash('sha256').update(readFileSync(join(OUT, 'today.png'))).digest('hex');
  const sheetHash = createHash('sha256').update(readFileSync(join(OUT, 'sheet.png'))).digest('hex');
  if (todayHash === sheetHash) throw new Error('截图内容自检失败：sheet.png 与 today.png 完全相同');
  await evalJS(`localStorage.removeItem('shike.prefs'); 1`);
} finally {
  try { ws && ws.close(); } catch { /* 忽略 */ }
  proc.kill();
  server.stop();
}
