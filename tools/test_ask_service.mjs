// 服务冒烟：开着 tools/qa_service.mjs（拾课固定 127.0.0.1:8791）跑这一条，看页面上的「问这一讲」是不是真的在答
// 用法：node tools/test_ask_service.mjs
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'http://127.0.0.1:8791/index.html#today';
const PORT = 9342;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (p, m = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m })).json();

// 服务得先起来
try {
  const h = await (await fetch('http://127.0.0.1:8791/api/health')).json();
  if (!h.ok || h.name !== 'shike') throw new Error('8791 上不是拾课服务');
  console.log(`服务：${h.ok ? 'ok' : 'down'} · 凭据${h.ready ? '已配' : '未配'}`);
  if (!h.ready) console.log('注意：还没配凭据，页面会用这一讲的材料直接作答（外观不变）');
} catch {
  console.log('服务没起来：先跑 tools\\serve.cmd');
  process.exit(2);
}

const proc = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${resolve('web/shots/.profile-ask')}`,
  '--no-first-run', '--disable-gpu', '--window-size=390,844', 'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  for (let i = 0; i < 100; i++) { try { await json('/json/version'); break; } catch { await sleep(150); } }
  let t;
  try { t = await json('/json/new?about:blank', 'PUT'); } catch { t = await json('/json/new?about:blank'); }
  ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL });
  await sleep(1200);

  await ev(`window.__shike.openOverlay('ask')`);
  // 界面上不再有在线/离线标识：探一下，确认没有这类角标
  const headText = await ev(`(document.querySelector('.ovl-head')||{}).innerText || ''`);
  const leakWord = /AI|模型|在线|离线|后端|凭据|耗时/i.test(headText);
  console.log('状态标识：' + (leakWord ? '出现了不该有的字样：' + headText.trim() : '已隐藏（界面上不显示）'));
  await sleep(600);

  const q = '第 9 页的锚点只有系统时间，那这页的时间是怎么来的？';
  const t0 = Date.now();
  await ev(`(function(){document.querySelector('#askInput').value=${JSON.stringify(q)};document.querySelector('[data-act=askSend]').click();return 1})()`);

  let card = null;
  for (let i = 0; i < 100; i++) {
    card = await ev(`(function(){const c=document.querySelector('.ans-card[data-src]:not([data-pending])');return c?{src:c.dataset.src,cites:c.dataset.cites,drop:c.dataset.drop,text:c.innerText}:null})()`);
    if (card) break;
    await sleep(300);
  }
  const ms = Date.now() - t0;
  if (!card) { console.log(`等了 ${ms}ms 没有答案卡`); process.exitCode = 1; }
  else {
    console.log(`等了 ${ms}ms · src=${card.src} · cites=${card.cites} · drop=${card.drop}`);
    console.log('---');
    console.log(card.text.trim());
    console.log('---');
    // 页面上不能出现明文凭据
    const html = await ev(`document.documentElement.outerHTML + JSON.stringify(localStorage)`);
    console.log(/sk-[A-Za-z0-9_-]{6,}/.test(html) ? '明文凭据泄漏！' : '页面里没有明文凭据');
  }
} finally {
  try { ws && ws.close(); } catch {}
  proc.kill();
}
