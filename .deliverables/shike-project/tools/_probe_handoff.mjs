import { spawn } from 'node:child_process';
import fs from 'node:fs';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const url = (process.argv[2] || 'http://127.0.0.1:8787/') + '#tab=mine';
const port = 9371;
const proc = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=.cache\\cdp-handoff', '--no-first-run', '--window-size=412,915', url], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
try {
  let list = null;
  for (let i = 0; i < 40; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (list.some((t) => t.type === 'page' && t.url.includes('8787'))) break; } catch { }
    await sleep(400);
  }
  const page = list.find((t) => t.type === 'page' && t.url.includes('8787'));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const waits = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } };
  await new Promise((r) => (ws.onopen = r));
  const cmd = (method, params = {}) => new Promise((res) => { const i = ++id; waits.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : r; };
  await sleep(1500);
  console.log('mine loaded:', await js(`!!document.querySelector('[data-act=import]')`));
  await js(`document.querySelector('[data-act=import]').click(); 1`);
  await sleep(150);
  console.log('overlay:', await js(`__shike.state.overlay`), 'mode:', await js(`__shike.state.handoffMode`));
  console.log('hasIn:', await js(`!!document.getElementById('handoffIn')`));
  console.log('segs:', await js(`Array.from(document.querySelectorAll('[data-act=handoffMode]')).map(b=>b.dataset.k).join(',')`));
  await js(`(document.querySelector('[data-act=handoffMode][data-k=import]')||{click(){}}).click(); 1`);
  await sleep(150);
  console.log('after seg click: mode', await js(`__shike.state.handoffMode`), 'hasIn', await js(`!!document.getElementById('handoffIn')`));
  console.log('body head:', String(await js(`document.getElementById('ovlBody').innerText`)).slice(0, 160).replace(/\n/g, ' | '));
} catch (e) { console.log('ERR', e.message); } finally { try { ws && ws.close(); } catch { } proc.kill(); }
