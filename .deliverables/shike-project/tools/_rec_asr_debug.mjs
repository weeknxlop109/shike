/** ASR 调试：把「取音频 → 解码 → 建模型 → 喂波形」四步拆开看是哪一步空 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9341;
const APP = 8799;
const BASE = `http://127.0.0.1:${APP}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const service = spawn(process.execPath, [resolve('tools/qa_service.mjs')], {
  env: { ...process.env, SHIKE_QA_MOCK: '1', PORT: String(APP) },
  stdio: 'ignore',
});
const browser = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${resolve('web/shots/.profile-asrdbg')}`, '--no-first-run', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const jget = async (p, m = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m })).json();
let ws;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(BASE + '/api/health'); break; } catch { await sleep(200); } }
  for (let i = 0; i < 100; i++) { try { await jget('/json/version'); break; } catch { await sleep(150); } }
  const target = await jget('/json/new?about:blank', 'PUT').catch(() => jget('/json/new?about:blank'));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pend = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    if (m.method === 'Runtime.consoleAPICalled') console.log('[console]', m.params.type, m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 400));
    if (m.method === 'Runtime.exceptionThrown') console.log('[page error]', ((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text || '').slice(0, 400));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const evalJS = async (expr, awaitP = true) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: awaitP });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: BASE + '/index.html' });
  await sleep(1200);

  console.log('1) audio:', JSON.stringify(await evalJS(`(async () => {
    const r = await fetch('/shots/fixtures/asr-phrase.wav');
    const blob = await r.blob();
    const ab = await blob.arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await ctx.decodeAudioData(ab.slice(0));
    const d = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < d.length; i += 97) peak = Math.max(peak, Math.abs(d[i]));
    return { bytes: ab.byteLength, dur: +buf.duration.toFixed(2), rate: buf.sampleRate, ch: buf.numberOfChannels, peak: +peak.toFixed(3) };
  })()`)));

  console.log('2) model:', JSON.stringify(await evalJS(`(async () => {
    const t0 = performance.now();
    if (!window.Vosk) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/asr/vosk.js'; s.onload = res; s.onerror = () => rej(new Error('vosk.js 加载失败')); document.head.appendChild(s); });
    const t1 = performance.now();
    let err = '';
    window.__model = await window.Vosk.createModel('/vendor/asr/model.tar.gz').catch((e) => { err = String(e && e.message || e); return null; });
    return { loadMs: Math.round(performance.now() - t1), model: !!window.__model, err: err.slice(0, 200), hasVosk: !!window.Vosk, keys: Object.keys(window.Vosk || {}).slice(0, 8) };
  })()`, true)));

  console.log('3) rec:', JSON.stringify(await evalJS(`(async () => {
    const log = [];
    try {
      const model = window.__model;
      const rec = new model.KaldiRecognizer(16000);
      rec.on('result', (m) => log.push('R:' + ((m.result && m.result.text) || '')));
      rec.on('partialresult', (m) => log.push('P:' + ((m.result && m.result.partial) || '')));
      const r = await fetch('/shots/fixtures/asr-phrase.wav');
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const buf = await ctx.decodeAudioData(await (await r.blob()).arrayBuffer());
      const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const off = new Off(1, Math.ceil(buf.duration * 16000), 16000);
      const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(0);
      const a16 = await off.startRendering();
      const d = a16.getChannelData(0);
      const c2 = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      for (let i = 0; i < d.length; i += 8192) {
        const n = Math.min(8192, d.length - i);
        const b = c2.createBuffer(1, n, 16000);
        b.copyToChannel(d.subarray(i, i + n), 0);
        rec.acceptWaveform(b);
      }
      let fin = '';
      try { const f = rec.retrieveFinalResult(); fin = (f && f.result && f.result.text) || ''; } catch (e) { log.push('finalErr:' + e.message); }
      await new Promise((r) => setTimeout(r, 3000));
      return { chars: d.length, log: log.slice(-8), fin };
    } catch (e) {
      return { err: String(e && e.message || e), log: log.slice(-4) };
    }
  })()`, true)));
} catch (e) {
  console.log('ERR', e.message);
} finally {
  try { ws && ws.close(); } catch {}
  browser.kill();
  service.kill();
}
