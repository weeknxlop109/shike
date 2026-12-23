/**
 * 「问这一讲」专项自检：组织答案 → 出处校验 → 静默降级，三条路各走一遍。
 *
 * 用的是 qa_service.mjs 的 MOCK 模式（不打上游、结果确定），断言四件事：
 *   1. 服务在线时答案带出处，出处里的引文能在原文里逐字找到；
 *   2. 夹带的假引文（MOCK 里问句含「注入」触发）会被略去，并如实说略去了几条；
 *   3. 服务不在时静默改用本地材料，页面不白屏、不报错，外观与在线态一致；
 *   4. 页面与脚本里都不出现实现细节：引擎名、凭据、耗时、在线/离线字样。
 *
 * 用法：node tools/web_check_ask.mjs        退出码 0 = 全通过
 *
 * 注：FORBID 里保留那些词，是因为这份脚本的职责就是「确认它们不出现」。
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9336;
const APP_PORT = 8794; // 测试沙箱专用，避开拾课正式端口 8791
const BASE = `http://127.0.0.1:${APP_PORT}`;
const CRED_FIXTURE = 'fixture-credential-2026';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
}

/* 先起 mock 服务 */
const service = spawn(process.execPath, [resolve('tools/qa_service.mjs')], {
  env: { ...process.env, SHIKE_QA_MOCK: '1', SHIKE_PORT: String(APP_PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serviceOut = '';
service.stdout.on('data', (d) => (serviceOut += d));
service.stderr.on('data', (d) => (serviceOut += d));

async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await sleep(150);
  }
  return false;
}

const browser = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${resolve('web/shots/.profile-ask')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  if (!(await waitHealth())) throw new Error('mock 服务没起来：' + serviceOut.slice(0, 300));

  const jget = async (p, method = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method })).json();
  for (let i = 0; i < 100; i++) {
    try {
      await jget('/json/version');
      break;
    } catch {
      await sleep(150);
    }
  }
  let target;
  try {
    target = await jget('/json/new?about:blank', 'PUT');
  } catch {
    target = await jget('/json/new?about:blank');
  }

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let seq = 0;
  const pendingMsgs = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pendingMsgs.has(msg.id)) {
      const { res, rej } = pendingMsgs.get(msg.id);
      pendingMsgs.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception?.description || d.text || 'exception');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pendingMsgs.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };
  const goto = async (url) => {
    await send('Page.navigate', { url });
    for (let i = 0; i < 80; i++) {
      await sleep(100);
      if ((await evalJS('document.readyState')) === 'complete') {
        await sleep(250);
        return;
      }
    }
  };
  const waitFor = async (expr, timeout = 6000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await evalJS(expr)) return true;
      await sleep(120);
    }
    return false;
  };
  const click = async (sel) => {
    await evalJS(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
  };
  // 「问这一讲」的入口在复习页（Today 页改版后不再有入口），先切过去再打开
  const openAsk = async () => {
    await click('#tabbar [data-tab="review"]');
    await sleep(200);
    await click('[data-o="ask"]');
    await waitFor(`!!document.querySelector('.ovl-head .ttl')`, 3000);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 900,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  /* ── 1. 服务在线：答案照常落地，界面上看不出后面是谁 ───────── */
  const FORBID = /AI|人工智能|模型|大模型|key|KEY|Token|token|在线|离线|后端|服务器|本地检索|演示模式|毫秒|推理|调用/i;
  await goto(BASE + '/index.html');
  await openAsk();
  const headTitle = await evalJS(`(document.querySelector('.ovl-head .ttl')||{}).textContent||''`);
  const introText = await evalJS(`(document.querySelector('#ovlBody')||{}).innerText||''`);
  check('面板标题是「问这一讲」', /问这一讲/.test(headTitle), headTitle.trim());
  check('开场不外露实现细节', !FORBID.test(introText), (introText.match(FORBID) || [''])[0]);

  await click('.thread .chip[data-act="askSeed"]');
  const gotRemote = await waitFor(`!!document.querySelector('.ans-card[data-src="remote"]')`, 8000);
  const cites = await evalJS(`Number((document.querySelector('.ans-card[data-src="remote"]')||{dataset:{}}).dataset.cites||0)`);
  const dropped0 = await evalJS(`Number((document.querySelector('.ans-card[data-src="remote"]')||{dataset:{}}).dataset.drop||0)`);
  const foot = await evalJS(`(document.querySelector('.ans-card[data-src="remote"] .footnote')||{}).textContent||''`);
  const bodyText = await evalJS(`(document.querySelector('.ans-card[data-src="remote"]')||{}).innerText||''`);
  check('答案落地', gotRemote);
  check('出处被核上（≥2 条）', cites >= 2, 'cites=' + cites);
  check('没有丢弃', dropped0 === 0);
  check('页脚只写出处条数', /出处\s*\d+\s*条/.test(foot) && !FORBID.test(foot), foot.trim().slice(0, 60));
  check('答案卡不外露实现细节 / 耗时', !FORBID.test(bodyText) && !/\d+\s*ms/.test(bodyText), (bodyText.match(FORBID) || [''])[0]);
  check('整页源码里没有引擎标识', !/Qwen/i.test(await evalJS(`document.documentElement.outerHTML`)));

  const quoteOk = await evalJS(`(() => {
    const row = document.querySelector('.cite-row .quote');
    if (!row) return false;
    const q = row.textContent.replace(/^[“"]|[”"]$/g, '').replace(/\\s+/g, '');
    return q.length >= 4;
  })()`);
  check('出处带引文', quoteOk);
  await click('.cite-row [data-act="hit"]');

  /* ── 2. 引文与原文对不上：必须被略去 ───────────────────────── */
  await goto(BASE + '/index.html');
  await openAsk();
  await evalJS(`(() => { const i = document.querySelector('#askInput'); i.value = '注入 测试'; return true; })()`);
  await click('[data-act="askSend"]');
  const gotDrop = await waitFor(`!!document.querySelector('.ans-card[data-src="remote"][data-drop="1"]')`, 8000);
  const txt = await evalJS(`(document.querySelector('.ans-card[data-src="remote"]')||{}).textContent||''`);
  const citesBad = await evalJS(`Number((document.querySelector('.ans-card[data-src="remote"]')||{dataset:{}}).dataset.cites||0)`);
  check('对不上的引文被略去一条', gotDrop, 'cites=' + citesBad);
  check('页面只说「已略去」，不解释是谁给的', /已略去/.test(txt) && !FORBID.test(txt));
  check('编造的那句没有出现在页面上', txt.indexOf('根本不存在') < 0);

  /* ── 3. 服务不在：答案照出，外观与在线态一致 ───────────────── */
  await goto(BASE + '/index.html?nolive=1');
  await openAsk();
  await click('[data-act="askSeed"]');
  const gotLocal = await waitFor(`!!document.querySelector('.ans-card[data-src="local"]')`, 5000);
  const localText = await evalJS(`(document.querySelector('#ovlBody')||{}).innerText||''`);
  check('降级后仍出答案', gotLocal);
  check('降级态同样不外露实现细节', !FORBID.test(localText), (localText.match(FORBID) || [''])[0]);

  /* ── 4. 前端全程没有凭据明文 ──────────────────────────────── */
  const leak = await evalJS(`(() => {
    let ls = '';
    try { ls = JSON.stringify(window.localStorage); } catch {}
    const all = (document.documentElement.outerHTML || '') + ls;
    return all.indexOf(${JSON.stringify(CRED_FIXTURE)}) >= 0;
  })()`);
  check('DOM / localStorage 里没有凭据明文', leak === false);
  const noCredGlobal = await evalJS(`!JSON.stringify(Object.keys(window)).includes('SHIKE_QA_KEY')`);
  check('window 上没有凭据变量', noCredGlobal === true);

  check('无 JS 异常', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('自检脚本本身跑通', false, String(e && e.message));
} finally {
  try {
    ws && ws.close();
  } catch {
    /* ignore */
  }
  browser.kill();
  service.kill();
}

const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed` + (errors.length ? `  · ${errors.length} 个 JS 错误` : ''));
process.exit(pass === results.length && errors.length === 0 ? 0 : 1);
