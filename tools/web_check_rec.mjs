/**
 * OCR / ASR 专项自检：确认「真的在本机认字、真的在本机听写」，而不是界面占位。
 *
 * 素材是随项目生成的两张固定文件（不依赖任何样例课）：
 *   web/shots/fixtures/ocr-board.png   一块板书（第 3 页 三个条件的逐条解释 …）
 *   web/shots/fixtures/asr-phrase.wav  一句中文（三个条件逐条解释，拉格朗日中值定理）
 *   web/shots/fixtures/asr-two.wav     同一句念两遍，中间隔 1 秒静音（长录音完整性）
 * 生成方式见 tools/_rec_fixtures.py 与 README §5 的说明；两者都是「本机 WASM」，不上传。
 *
 * 断言：
 *   1. 识别组件在位：/vendor/ocr 与 /vendor/asr 的模型都能取到；
 *   2. OCR 认得出板书上的字（含「拉格朗日」「三个条件」），并给出耗时；
 *   3. ASR 听得出这句中文（含「条件」），不是空串；
 *   4. 导入流程把它们当成材料读进来：两份都识别成功、正文可搜索；
 *   5. 收下之后，「问这一讲」能拿这一讲的本地材料答出与照片/录音有关的内容。
 *
 * 用法：node tools/web_check_rec.mjs      退出码 0 = 全通过（约 20–40 秒）
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9338;
const APP_PORT = 8793;
const BASE = `http://127.0.0.1:${APP_PORT}`;
const OCR_IMG = '/shots/fixtures/ocr-board.png';
const ASR_WAV = '/shots/fixtures/asr-phrase.wav';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
}

const service = spawn(process.execPath, [resolve('tools/qa_service.mjs')], {
  env: { ...process.env, SHIKE_QA_MOCK: '1', SHIKE_PORT: String(APP_PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const browser = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${resolve('web/shots/.profile-rec')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) break;
    } catch {
      /* 还没起来 */
    }
    await sleep(150);
  }
  const jget = async (p, m = 'GET') => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m })).json();
  for (let i = 0; i < 100; i++) {
    try {
      await jget('/json/version');
      break;
    } catch {
      await sleep(150);
    }
  }
  const target = await jget('/json/new?about:blank', 'PUT').catch(() => jget('/json/new?about:blank'));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push((d.exception && d.exception.description) || d.text || 'exception');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJS = async (expr, timeoutMs = 120000) => {
    const r = await send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
      timeout: timeoutMs,
    });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || 'eval failed');
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: BASE + '/index.html?nolive=1' });
  for (let i = 0; i < 80; i++) {
    await sleep(100);
    if ((await evalJS('document.readyState')) === 'complete') break;
  }
  await sleep(400);

  /* 1. 组件在位 */
  const probe = await evalJS('__shike.recogProbe()');
  check('OCR 组件在位（tesseract + chi_sim/eng）', probe && probe.ocr === true, (probe && probe.why && probe.why.ocr) || '');
  check('ASR 组件在位（vosk + small-cn 模型）', probe && probe.asr === true, (probe && probe.why && probe.why.asr) || '');

  /* 2. OCR 真认字 */
  const ocr = await evalJS(`__shike.ingestOcr(${JSON.stringify(OCR_IMG)})`);
  const ocrText = (ocr && ocr.text) || '';
  check('OCR 认出板书里的「拉格朗日」', ocrText.indexOf('拉格朗日') >= 0, ocrText.slice(0, 40));
  check('OCR 认出「三个条件」', ocrText.indexOf('三个条件') >= 0, '');
  check('OCR 给出把握与耗时', !!(ocr && ocr.conf > 0 && ocr.ms > 0), ocr ? `conf=${ocr.conf} · ${ocr.ms}ms` : '');
  check('OCR 没有把中文切成一个个字', ocrText.indexOf('拉 格') < 0, '');

  /* 3. ASR 真听写 */
  const asr = await evalJS(`__shike.ingestAsr(${JSON.stringify(ASR_WAV)})`);
  const asrText = (asr && asr.text) || '';
  check('ASR 听出这句中文（非空）', asrText.replace(/\s/g, '').length >= 4, asrText.slice(0, 50));
  check('ASR 听出「条件」', asrText.indexOf('条件') >= 0, '');
  check('ASR 给出耗时', !!(asr && asr.ms > 0), asr ? asr.ms + 'ms' : '');

  /* 3b. 录音读取回归：兼容性 decode 和重采样降级都必须留下可诊断的错误/16k 音频 */
  const audioHelpers = await evalJS(`(() => {
    const r = window.ShikeRecog;
    return {
      hasDecoder: typeof r._to16k === 'function',
      hasFallback: typeof r._linearResample === 'function',
      hasFloatFeed: /acceptWaveformFloat/.test(String(r.asrBlob)),
    };
  })()`);
  check('识别层有兼容解码与纯 JS 重采样兜底', audioHelpers && audioHelpers.hasDecoder && audioHelpers.hasFallback, JSON.stringify(audioHelpers));
  check('Vosk 接收 16k Float32 分块（不再逐块造 AudioContext）', audioHelpers && audioHelpers.hasFloatFeed, JSON.stringify(audioHelpers));
  const audioFallback = await evalJS(`(() => {
    const r = window.ShikeRecog;
    const x = r._linearResample(new Float32Array([0, 1, 0, -1]), 4, 8);
    return { len: x.length, first: x[0], last: x[x.length - 1] };
  })()`);
  check('纯 JS 采样率降级输出长度与边界正确', audioFallback && audioFallback.len === 8 && audioFallback.first === 0 && Math.abs(audioFallback.last + 1) < 1e-6, JSON.stringify(audioFallback));

  /* 3c. 长录音不能只听第一句：两遍同一句 + 句间静音，第二遍也要读出来 */
  const asrTwo = await evalJS(`__shike.ingestAsr('/shots/fixtures/asr-two.wav')`);
  const asrTwoText = (asrTwo && asrTwo.text) || '';
  const condCount = (asrTwoText.match(/条件/g) || []).length;
  check('两句话的长录音整段读出（「条件」出现两次）', condCount >= 2, `出现 ${condCount} 次 · ${asrTwoText.slice(-40)}`);
  check('长录音没有把后面一句丢掉', asrTwoText.length >= asrText.replace(/\s/g, '').length * 2 - 2, `${asrTwoText.replace(/\s/g, '').length} 字 / 单句 ${asrText.replace(/\s/g, '').length} 字`);

  /* 4. 导入流程：两份材料都被读进来 */
  await evalJS(`__shike.ingestFromUrls([${JSON.stringify(OCR_IMG)}, ${JSON.stringify(ASR_WAV)}])`);
  await sleep(300);
  const started = await evalJS(`(() => { __shike.ingRealRun(); return true; })()`);
  check('导入流程跑起来了', started === true);
  let done = false;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if ((await evalJS(`__shike.state.ingest.phase`)) === 'done') {
      done = true;
      break;
    }
  }
  check('导入识别完成（phase=done）', done);
  const kinds = await evalJS(`__shike.state.ingest.texts.map((t) => t.kind)`);
  check('两份材料都产出了文字', Array.isArray(kinds) && kinds.length === 2, JSON.stringify(kinds));
  const pts = await evalJS(`__shike.state.ingest.points.length`);
  check('按行/句切出了重点', pts > 3, 'points=' + pts);
  const recText = await evalJS(`(document.querySelector('#ovlBody')||{}).innerText||''`);
  check('结果页写明「本机识别」', /本机识别/.test(recText));
  check('结果页写明读不了哪一份（如果有）', /读不了|认出 \d+ 字/.test(recText), recText.split('\n').find((l) => /拿出|认出/.test(l)) || '');
  const reimport = await evalJS(`(() => {
    const input = document.querySelector('#ingFile');
    const button = document.querySelector('#ovlBody [data-act="ingPick"]');
    if (!input || !button) return { ok: false, why: '结果页没有重新导入入口' };
    let calls = 0;
    const oldClick = input.click;
    input.click = () => { calls += 1; };
    button.click();
    input.click = oldClick;
    return { ok: calls === 1 && window.__shike.state.overlay === 'ingest', calls };
  })()`);
  check('识别结果页可以直接重新导入（不离开当前页）', reimport && reimport.ok === true, reimport ? JSON.stringify(reimport) : '');
  const planArrow = await evalJS(`(() => {
    const rows = Array.from(document.querySelectorAll('#ovlBody .ing-pt [data-act="go"]'));
    const row = rows.find((b) => b.dataset.go === 'ingest');
    if (!row) return { ok: false, why: '结果页没有「明早 8:00」那一行' };
    row.click();
    return { ok: window.__shike.state.overlay === 'ingest' && !!document.querySelector('#ovlBody [data-act="ingPick"]'), go: row.dataset.go };
  })()`);
  check('结果页「明早 8:00」的箭头点得动（去导入页，不是空点）', planArrow && planArrow.ok === true, planArrow ? JSON.stringify(planArrow) : '');

  /* 4b. 真在结果页重新导入一次：选完文件要回到「挑完材料」那一页，再点「开始整理」还能出结果 */
  const reingest = await evalJS(`(async () => {
    const input = document.querySelector('#ingFile');
    if (!input) return { why: '没有 #ingFile' };
    const dt = new DataTransfer();
    for (const u of [${JSON.stringify(OCR_IMG)}, ${JSON.stringify(ASR_WAV)}]) {
      const b = await (await fetch(u)).blob();
      dt.items.add(new File([b], u.split('/').pop(), { type: b.type }));
    }
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    const st = window.__shike.state;
    return {
      phase: st.ingest.phase,
      overlay: st.overlay,
      n: (st.ingest.real || []).length,
      hasStart: !!document.querySelector('#ovlBody [data-act="ingStartReal"]'),
      hasPick: !!document.querySelector('#ovlBody [data-act="ingPick"]'),
      head: ((document.querySelector('#ovlBody') || {}).innerText || '').split('\\n')[0],
    };
  })()`);
  check(
    '在结果页选完文件 → 回到「挑完材料」那一页（不卡在结果页）',
    reingest && reingest.phase === 'real' && reingest.overlay === 'ingest' && reingest.n === 2 && reingest.hasStart && reingest.hasPick,
    reingest ? JSON.stringify(reingest) : '',
  );
  await evalJS(`(() => { document.querySelector('#ovlBody [data-act="ingStartReal"]').click(); return true; })()`);
  let done2 = false;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if ((await evalJS(`__shike.state.ingest.phase`)) === 'done') {
      done2 = true;
      break;
    }
  }
  const again = await evalJS(`(() => ({
    texts: __shike.state.ingest.texts.map((t) => t.kind),
    pick: !!document.querySelector('#ovlBody [data-act="ingPick"]'),
  }))()`);
  check('重新导入后再点「开始整理」→ 又出一次结果，且仍带「重新导入」', done2 && again.texts.length === 2 && again.pick, JSON.stringify(again));

  /* 5. 收下 → 这一讲的本地问答能用上它 */
  await evalJS(`(() => { document.querySelector('[data-act="ingAccept"]').click(); return true; })()`);
  await sleep(400);
  const saved = await evalJS(`__shike.state.ingest.saved`);
  check('收下之后留在这一讲里', saved === true);

  await evalJS(`(() => { __shike.openOverlay('ask'); const i = document.querySelector('#askInput'); i.value = '拉格朗日'; return true; })()`);
  await sleep(200);
  await evalJS(`(() => { document.querySelector('[data-act="askSend"]').click(); return true; })()`);
  let ans = '';
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    ans = await evalJS(`(document.querySelector('.ans-card')||{}).innerText||''`);
    if (ans) break;
  }
  check('问「拉格朗日」能从照片文字里答出来', ans.indexOf('拉格朗日') >= 0, ans.split('\n')[0] || '');
  check('答案标了出处类型（照片文字 / 转写）', /照片文字|转写|录音/.test(ans), (ans.match(/照片文字|录音转写|转写/) || [''])[0]);

  /* 6. 课件正文：.pptx / .docx 真读得出来；旧版 .ppt / PDF 说清原因，不冒充「照片太糊」 */
  const deck = await evalJS(`__shike.ingestDoc('/shots/fixtures/deck-sample.pptx')`);
  const deckText = (deck && deck.text) || '';
  check('.pptx 读出正文（含「拉格朗日中值定理」）', deckText.indexOf('拉格朗日中值定理') >= 0, deckText.slice(0, 40));
  check('.pptx 按页给（2 页）', !!(deck && deck.pages && deck.pages.length === 2), deck ? 'pages=' + (deck.pages || []).length : '');
  check('.pptx 不拆字、不串页', deckText.indexOf('拉 格') < 0 && deckText.indexOf('例题：构造辅助函数') >= 0, '');

  const docx = await evalJS(`__shike.ingestDoc('/shots/fixtures/doc-sample.docx')`);
  check('.docx 读出正文（含「三个条件」）', !!docx && docx.text.indexOf('三个条件') >= 0, ((docx && docx.text) || '').slice(0, 40));

  const empty = await evalJS(`__shike.ingestDoc('/shots/fixtures/deck-empty.pptx')`);
  check('全是图片的课件：读出空正文，不编字', !!empty && !empty.text, JSON.stringify(empty && empty.text));

  const oldPpt = await evalJS(`__shike.ingestDoc(${JSON.stringify(OCR_IMG)}, '旧课件.ppt').then(() => '', (e) => e.message)`);
  check('旧版 .ppt 说清「另存为 .pptx」', /另存为 \.pptx/.test(oldPpt), oldPpt);
  const pdf = await evalJS(`__shike.ingestDoc(${JSON.stringify(OCR_IMG)}, '讲义.pdf').then(() => '', (e) => e.message)`);
  check('PDF 说清「还没解析」而不是模糊', /PDF/.test(pdf) && /转成 \.pptx/.test(pdf), pdf);

  /* 6b. 只导一份课件：结果页要出字、出处是「课件」，不能出现「照片太糊或太暗」 */
  await evalJS(`__shike.ingestFromUrls(['/shots/fixtures/deck-sample.pptx'])`);
  await sleep(300);
  await evalJS(`(() => { __shike.ingRealRun(); return true; })()`);
  let deckDone = false;
  for (let i = 0; i < 60; i++) {
    await sleep(300);
    if ((await evalJS(`__shike.state.ingest.phase`)) === 'done') {
      deckDone = true;
      break;
    }
  }
  const deckState = await evalJS(`(() => ({
    texts: __shike.state.ingest.texts.map((t) => t.kind),
    n: __shike.state.ingest.points.length,
    locs: __shike.state.ingest.points.slice(0, 3).map((p) => p.at),
    page: (document.querySelector('#ovlBody') || {}).innerText || '',
  }))()`);
  check('只导一份 .pptx → 走完并产出「课件文字」', deckDone && deckState.texts.length === 1 && deckState.texts[0] === '课件文字', JSON.stringify(deckState.texts));
  check('课件切出了重点，出处写「课件 · 第 N 页 · 第 N 行」', deckState.n > 0 && deckState.locs.every((l) => /^课件 · 第 \d+ 页 · 第 \d+ 行$/.test(l)), JSON.stringify(deckState.locs));
  check('结果页认出了字', /认出 [1-9]\d* 字/.test(deckState.page), (deckState.page.split('\n').find((l) => /认出/.test(l)) || '').trim());
  check('课件导入不误报「照片太糊或太暗」', deckState.page.indexOf('照片太糊或太暗') < 0, '');
  check('结果页写明「本机识别」', /本机识别/.test(deckState.page));

  /* 6c. 混合：一份读得出的课件 + 一份读不出的 PDF + 一张 OCR 认不出字的照片，三种原因分开写 */
  const mixed = await evalJS(`(async () => {
    const st = window.__shike;
    const png = await (await fetch(${JSON.stringify(OCR_IMG)})).blob();
    const pptx = await (await fetch('/shots/fixtures/deck-sample.pptx')).blob();
    const orig = window.ShikeRecog.ocrBlob;
    window.ShikeRecog.ocrBlob = async () => ({ text: '', ms: 1, conf: 0, engine: 'stub' });
    st.ingestRealList([
      { name: '第3讲课件.pptx', kind: 'ppt', blob: new File([pptx], '第3讲课件.pptx') },
      { name: '补充讲义.pdf', kind: 'ppt', blob: new File([png], '补充讲义.pdf') },
      { name: '板书.jpg', kind: 'photo', blob: new File([png], '板书.jpg') },
    ]);
    st.ingRealRun();
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 200));
      if (st.state.ingest.phase === 'done') break;
    }
    window.ShikeRecog.ocrBlob = orig;
    return {
      phase: st.state.ingest.phase,
      texts: st.state.ingest.texts.map((t) => t.kind),
      bad: Array.from(document.querySelectorAll('#ovlBody [data-rec-bad="1"]')).map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      page: (document.querySelector('#ovlBody') || {}).innerText || '',
    };
  })()`);
  check('混合导入走完', mixed && mixed.phase === 'done', mixed ? mixed.phase : '');
  check('混合导入：课件读出、PDF 与照片各算一份没读出', mixed && mixed.texts.join() === '课件文字' && mixed.bad.length === 2, mixed ? JSON.stringify(mixed.bad) : '');
  check(
    '没读出的两份各写各的原因',
    mixed && mixed.bad.some((b) => /补充讲义\.pdf/.test(b) && /PDF/.test(b)) && mixed.bad.some((b) => /板书\.jpg/.test(b) && /照片太糊/.test(b)),
    mixed ? JSON.stringify(mixed.bad) : '',
  );
  check('混合导入结果页仍有「没读出的 · 2 份」', mixed && /没读出的 · 2 份/.test(mixed.page), '');

  /* 6d. #ingFile 仍然允许选课件和常见录音格式 */
  const accept = await evalJS(`(document.querySelector('#ingFile') || {}).accept || ''`);
  check('选文件的入口允许 .pptx / .docx / .pdf', /\.pptx/.test(accept) && /\.docx/.test(accept) && /\.pdf/.test(accept), accept);
  check('选文件的入口允许 WebM / M4A / FLAC / Opus 录音', /\.webm/.test(accept) && /\.m4a/.test(accept) && /\.flac/.test(accept) && /\.opus/.test(accept), accept);

  /* 6e. 导入页说「拖进来」就必须能拖：拖进录音文件 → 真的进待整理清单 */
  const dropped = await evalJS(`(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([1, 2, 3, 4])], '课堂-浏览器录音.webm', { type: 'audio/webm' }));
    dt.items.add(new File([new Uint8Array([5, 6, 7, 8])], '手机录音.m4a', { type: 'audio/mp4' }));
    const target = document.querySelector('.ingdrop') || document.querySelector('#ovlMask') || document.body;
    const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
    target.dispatchEvent(over);
    const dropEv = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
    target.dispatchEvent(dropEv);
    await new Promise((r) => setTimeout(r, 200));
    const st = window.__shike.state;
    return {
      prevented: dropEv.defaultPrevented,
      phase: st.ingest.phase,
      kinds: (st.ingest.real || []).map((f) => f.kind),
      names: (st.ingest.real || []).map((f) => f.name),
      start: !!document.querySelector('[data-act=ingStartReal]'),
    };
  })()`);
  check(
    '把录音拖进导入页 → 真的进待整理清单（不再只是文案）',
    dropped && dropped.prevented && dropped.phase === 'real' && dropped.kinds.join() === 'voice,voice' && dropped.start,
    dropped ? JSON.stringify(dropped) : '',
  );

  check('无 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('自检脚本本身跑通', false, String((e && e.message) || e));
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
