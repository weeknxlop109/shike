/** 一次性探针：确认 OCR/ASR 在本机浏览器里真的能跑（不是自检套件） */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9340;
const APP = 8798;
const BASE = `http://127.0.0.1:${APP}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const service = spawn(process.execPath, [resolve('tools/qa_service.mjs')], {
  env: { ...process.env, SHIKE_QA_MOCK: '1', PORT: String(APP) },
  stdio: 'ignore',
});
const browser = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${resolve('web/shots/.profile-recprobe')}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

const jget = async (p, m = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m })).json();
let ws;
try {
  for (let i = 0; i < 60; i++) {
    try { await fetch(BASE + '/api/health'); break; } catch { await sleep(200); }
  }
  for (let i = 0; i < 100; i++) { try { await jget('/json/version'); break; } catch { await sleep(150); } }
  const target = await jget('/json/new?about:blank', 'PUT').catch(() => jget('/json/new?about:blank'));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pend = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    if (m.method === 'Runtime.consoleAPICalled') console.log('[console]', m.params.type, m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300));
    if (m.method === 'Runtime.exceptionThrown') console.log('[page error]', (m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: BASE + '/index.html' });
  await sleep(1200);
  console.log('probe:', JSON.stringify(await evalJS('__shike.recogProbe()')));
  const which = process.argv[2] || 'ocr';
  if (which === 'ocr') {
    const t0 = Date.now();
    const r = await evalJS(`__shike.ingestOcr('/shots/fixtures/ocr-board.png')`);
    console.log('OCR', Math.round((Date.now() - t0) / 100) / 10 + 's', JSON.stringify(r).slice(0, 800));
  } else {
    const r = await evalJS(`__shike.ingestAsr('/shots/fixtures/asr-phrase.wav')`);
    console.log('ASR', JSON.stringify(r).slice(0, 800));
    const codes = await evalJS(`__shike.ingestAsr('/shots/fixtures/asr-phrase.wav').then((x) => [...x.text].slice(0, 40).map((c) => c.codePointAt(0).toString(16)).join(' '))`);
    console.log('CODES', codes);
    console.log('SRC', await evalJS(`fetch('/js/recog.js').then((r) => r.text()).then((t) => t.includes('u3000') + '/' + t.length)`));
    console.log('SELF', await evalJS(`__shike.ingestAsr('/shots/fixtures/asr-phrase.wav').then((x) => x.text.replace(/([\\u4e00-\\u9fa5])[\\s\\u3000]+([\\u4e00-\\u9fa5])/g, '$1$2'))`));
    console.log('RAW', JSON.stringify(await evalJS('window.__asrRaw || null')));
    console.log('CLEAN', JSON.stringify(await evalJS('window.__asrClean || null')));
  }
} catch (e) {
  console.log('ERR', e.message);
} finally {
  try { ws && ws.close(); } catch {}
  browser.kill();
  service.kill();
}
