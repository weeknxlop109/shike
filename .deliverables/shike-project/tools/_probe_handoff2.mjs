import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = pathToFileURL(resolve('web/index.html')).href;
const PORT = 9373;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(
  EDGE,
  ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${resolve('web/shots/.profile-probe')}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--allow-file-access-from-files', 'about:blank'],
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
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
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
  console.log('tab mine:', await js(`!!document.querySelector('#s-mine.on')`));
  console.log('import row:', await js(`!!document.querySelector('[data-act=import]')`));
  console.log('click:', await js(`(function(){var e=document.querySelector('[data-act=import]'); if(!e) return 'missing'; e.click(); return 'ok';})()`));
  await sleep(200);
  console.log('overlay:', await js(`window.__shike.state.overlay`), '| mode:', await js(`window.__shike.state.handoffMode`));
  console.log('handoffIn:', await js(`!!document.getElementById('handoffIn')`));
  console.log('segs:', await js(`JSON.stringify(Array.from(document.querySelectorAll('[data-act=handoffMode]')).map(b => b.getAttribute('data-k')))`));
  console.log('ovlBody:', String(await js(`document.getElementById('ovlBody') ? document.getElementById('ovlBody').innerText.replace(/\\s+/g,' ').slice(0,200) : 'no body'`)));
} catch (e) { console.log('ERR', e.message); } finally { try { ws && ws.close(); } catch { } proc.kill(); }
