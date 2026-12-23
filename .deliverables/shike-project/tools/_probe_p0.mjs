import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import http from 'node:http';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = pathToFileURL(resolve('web/index.html')).href;
const PORT = 9361;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (path) =>
  new Promise((res, rej) => {
    http
      .get({ host: '127.0.0.1', port: PORT, path }, (r) => {
        let b = '';
        r.on('data', (c) => (b += c));
        r.on('end', () => res(JSON.parse(b)));
      })
      .on('error', rej);
  });

const proc = spawn(EDGE, [
  `--remote-debugging-port=${PORT}`,
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--user-data-dir=' + resolve('.cache/cdp-probe'),
  'about:blank',
]);
proc.stderr.on('data', () => {});

let ws;
let id = 0;
const pending = new Map();
const send = (method, params) =>
  new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });

try {
  let target;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await json('/json/list');
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch {
      /* 还没起来 */
    }
    await sleep(200);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let loaded = false;
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
    } else if (m.method === 'Page.loadEventFired') loaded = true;
  };
  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + JSON.stringify(r.exceptionDetails.exception));
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `${PAGE}?s=${Date.now()}&nolive=1&reset=1#check` });
  for (let i = 0; i < 80 && !loaded; i++) await sleep(100);
  await sleep(400);
  console.log('before:', await evalJS(`window.__shike.state.checklist.filter(function(c){return c.state==='unknown'}).length`));
  console.log(
    'clicks:',
    await evalJS(
      `(function(){var n=0;for(;;){var b=document.querySelector('#s-check [data-act=pass]');if(!b)break;b.click();n++;if(n>30)break;}return n})()`,
    ),
  );
  await sleep(300);
  console.log(
    'after:',
    await evalJS(
      `JSON.stringify({unknown:window.__shike.state.checklist.filter(function(c){return c.state==='unknown'}).length,filter:window.__shike.state.filter,txt:(document.querySelector('#s-check')||{}).innerText})`,
    ),
  );
} catch (e) {
  console.error('ERR', e.message);
} finally {
  try { ws && ws.close(); } catch {}
  proc.kill();
}
