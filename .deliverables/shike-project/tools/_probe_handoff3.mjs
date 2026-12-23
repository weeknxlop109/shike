import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = pathToFileURL(resolve('web/index.html')).href;
const PORT = 9374;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(
  EDGE,
  ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${resolve('web/shots/.profile-probe2')}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--allow-file-access-from-files', 'about:blank'],
  { stdio: 'ignore' },
);
let ws;
const json = async (p, m = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m })).json();
try {
  for (let i = 0; i < 100; i++) { try { await json('/json/version'); break; } catch { await sleep(150); } }
  let t; try { t = await json('/json/new?about:blank', 'PUT'); } catch { t = await json('/json/new?about:blank'); }
  ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pend = new Map();
  const errs = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') errs.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text || '').split('\n').slice(0, 3).join(' | '));
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++seq; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'THROW: ' + (r.exceptionDetails.exception?.description || '').split('\n')[0];
    const rr = r.result || {};
    return rr.result ? rr.result.value : rr.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `${PAGE}?probe=${Date.now()}&nolive=1&reset=1#mine` });
  await sleep(2500);
  console.log('click:', await js(`(function(){var e=document.querySelector('[data-act=import]'); if(!e) return 'missing'; e.click(); return 'ok';})()`));
  await sleep(300);
  console.log('overlay:', await js(`window.__shike.state.overlay`), '| body len:', await js(`(document.getElementById('ovlBody')||{}).innerHTML ? document.getElementById('ovlBody').innerHTML.length : -1`));
  console.log('errors:', errs.length ? errs.join(' /// ') : '(none)');
} catch (e) { console.log('ERR', e.message); } finally { try { ws && ws.close(); } catch { } proc.kill(); }
