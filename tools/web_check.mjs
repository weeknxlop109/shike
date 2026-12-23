/**
 * 网页版交互自检：用 DevTools 协议真的点一遍关键路径，顺带收集所有 JS 异常。
 *
 * 覆盖：五个屏的首屏断言 · 待确认（采纳/改到别处/撤销）· 复习（翻面→打分升盒）
 *      · 上课堂（拍板书 → 钉锚点 → 待同步 +1）· 换设备（接力包体积、网络三档、导出）
 *      · 桌面窗口下画框仍是「一台手机」的等比。
 *
 * 用法：node tools/web_check.mjs
 * 退出码 0 = 全部通过；1 = 有断言不成立或有 JS 报错。
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE = pathToFileURL(resolve('web/index.html')).href;
const PORT = 9335;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
}

async function json(path, method = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method });
  return r.json();
}

const proc = spawn(
  EDGE,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${resolve('web/shots/.profile-check')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  for (let i = 0; i < 100; i++) {
    try { await json('/json/version'); break; } catch { await sleep(150); }
  }
  let target;
  try { target = await json('/json/new?about:blank', 'PUT'); } catch { target = await json('/json/new?about:blank'); }

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const pending = new Map();
  let loaded = false;

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      return;
    }
    if (msg.method === 'Page.loadEventFired') loaded = true;
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception?.description || d.text || 'unknown exception');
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

  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 411, height: 891, deviceScaleFactor: 1, mobile: true });

  // keep=true：不清本机保存（用来验「刷新不丢」）；默认 reset=1 每次回到演示初态
  const nav = async (tab, keep) => {
    loaded = false;
    await send('Page.navigate', {
      url: `${PAGE}?s=${Date.now()}&nolive=1${keep ? '' : '&reset=1'}#${tab}`,
    });
    for (let i = 0; i < 80 && !loaded; i++) await sleep(100);
    await sleep(300);
  };

  const click = (sel) =>
    evalJS(`(function(){var e=document.querySelector(${JSON.stringify(sel)}); if(!e) return 'missing'; e.click(); return 'ok';})()`);

  const text = (sel) => evalJS(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent || ''`);

  const tally = async () =>
    JSON.parse(
      await evalJS(
        `JSON.stringify(window.__shike.state.checklist.reduce(function(a,c){a[c.state]=(a[c.state]||0)+1;return a},{}))`,
      ),
    );

  // ---- 1. 今天：一屏只说一件事 ----
  await nav('today');
  await evalJS('localStorage.clear(); 1');
  await nav('today');
  check('首屏停在「今天」', (await evalJS(`!!document.querySelector('#s-today.on')`)) === true);
  check('底栏「知识点」入口存在（旧「待确认」标签已换掉）', (await text('#tabbar [data-tab=check]')).includes('知识点') && !(await text('#tabbar [data-tab=check]')).includes('待确认'));
  check('还没导入知识点时，底栏不显示角标', (await evalJS(`!document.querySelector('#tabbar [data-tab=check] .badge')`)) === true);
  check('复习角标 = 1（今天有到期的卡）', (await text('#tabbar [data-tab=review] .badge')).trim() === '1');
  const hero = await text('#s-today');
  check('今天页首屏就是「拾课」和一句话说明', /拾课/.test(hero) && /AI 帮你整理课堂材料，智能复习知识点/.test(hero));
  check('今天页不再出现设计者术语（34:00 / 权重 / 盒 / 覆盖率）', !/34:00|权重|第 ?[1-5] ?盒|覆盖 ?\d+%/.test(hero));
  check('还没导入课表时，「今天的课」明说怎么开始', /还没有课表/.test(hero) && /导入一次/.test(hero));
  check('今天页给三步用法和三个导入入口', /导入课堂材料/.test(hero) && /AI 自动整理重点/.test(hero) && /按时复习巩固/.test(hero) && /拍照导入/.test(hero) && /录音导入/.test(hero) && /课件导入/.test(hero));
  check('今天页有「查看演示效果」和本机保存说明', /查看演示效果/.test(hero) && /数据仅保存在本机/.test(hero));

  // ---- 2. 知识点：来源筛选 / 搜索 / 点回时间轴 ----
  await nav('check');
  const knowEmpty = JSON.parse(await evalJS(`JSON.stringify({
    title: (document.querySelector('#s-check .knowledge-head .eyebrow')||{}).textContent || '',
    text: (document.querySelector('#s-check')||{}).textContent || '',
    importBtn: !!document.querySelector('#s-check [data-act=ovl][data-o=ingest]')
  })`));
  check('知识点页标题与空状态（0 条）', knowEmpty.title.includes('0 条') && /这里还空着/.test(knowEmpty.text) && knowEmpty.importBtn, knowEmpty.title);
  await evalJS(`(function(){
    var s = __shike.state;
    s.ingest.saved = true;
    s.ingest.points = [
      { id: 'kq-photo', src: '照片', at: 'p.3', text: '三个条件的结构图', sourceFile: '板书.jpg', conf: 0.9 },
      { id: 'kq-voice', src: '语音', at: '10:00', text: '罗尔定理只换端点值这一条', sourceFile: '课堂录音.m4a', conf: 0.8 },
      { id: 'kq-ppt', src: 'PPT', at: '第 4 页', text: '中值定理三兄弟对照表', sourceFile: '第4讲.pptx', conf: 0.85 }
    ];
    s.segments = s.segments.filter(function (x) { return x.origin !== 'ingest'; });
    __shike.render();
    return 1;
  })()`);
  await sleep(300);
  const know = JSON.parse(await evalJS(`JSON.stringify({
    title: (document.querySelector('#s-check .knowledge-head .eyebrow')||{}).textContent || '',
    rows: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
    filters: Array.from(document.querySelectorAll('#s-check [data-act=knowledgeFilter]')).map(function (b) { return b.textContent.replace(/\\s+/g, ''); }),
    chips: Array.from(document.querySelectorAll('#s-check [data-act=knowledgeOpen] .chip')).map(function (e) { return e.textContent.trim(); }),
    body: (document.querySelector('#s-check')||{}).textContent || '',
    badge: ((document.querySelector('#tabbar [data-tab=check] .badge')||{}).textContent || '').trim()
  })`));
  check('注入 3 个知识点 → 标题 3 条、列表 3 条、角标 3', know.title.includes('3 条') && know.rows === 3 && know.badge === '3', know.rows + ' 行 · 角标 ' + know.badge);
  check(
    '知识点页有来源筛选和来源标签（全部 / 图片 / 语音 / PPT）',
    know.filters.length === 4 &&
      know.filters[0].includes('全部') &&
      know.filters[1].includes('图片') &&
      know.filters[2].includes('语音') &&
      know.filters[3].includes('PPT') &&
      ['图片', '语音', 'PPT'].every(function (k) { return know.chips.indexOf(k) >= 0; }),
    know.filters.join(' | '),
  );
  check('知识点保留原文出处与来源文件', /p\.3/.test(know.body) && /板书\.jpg/.test(know.body) && /第4讲\.pptx/.test(know.body));
  await click('#s-check [data-act=knowledgeFilter][data-k=photo]');
  const knowFilter = JSON.parse(await evalJS(`JSON.stringify({
    n: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
    text: (document.querySelector('#s-check')||{}).textContent || ''
  })`));
  check('点「图片」筛选只剩 1 条照片知识点', knowFilter.n === 1 && /三个条件的结构图/.test(knowFilter.text), knowFilter.n + ' 条');
  await click('#s-check [data-act=knowledgeFilter][data-k=all]');
  await evalJS(`(function(){var i=document.querySelector('#knowledgeSearch');i.value='中值定理';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const knowSearch = JSON.parse(await evalJS(`JSON.stringify({
    n: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
    text: (document.querySelector('#s-check')||{}).textContent || '',
    val: (document.querySelector('#knowledgeSearch')||{}).value || ''
  })`));
  check('知识点搜索边打边筛，输入框保住', knowSearch.n === 1 && /三兄弟对照表/.test(knowSearch.text) && knowSearch.val === '中值定理', knowSearch.n + ' 条');
  await evalJS(`(function(){var i=document.querySelector('#knowledgeSearch');i.value='不存在的知识点';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const knowMiss = JSON.parse(await evalJS(`JSON.stringify({
    text: (document.querySelector('#s-check')||{}).textContent || '',
    reset: !!document.querySelector('#s-check [data-act=knowledgeReset]')
  })`));
  check('搜索没结果时说明「没有符合条件的知识点」并给「看全部」', /没有符合条件的知识点/.test(knowMiss.text) && knowMiss.reset);
  await click('#s-check [data-act=knowledgeReset]');
  await sleep(150);
  const knowReset = JSON.parse(await evalJS(`JSON.stringify({
    n: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
    val: (document.querySelector('#knowledgeSearch')||{}).value || ''
  })`));
  check('点「看全部」清掉搜索与筛选，3 条回来', knowReset.n === 3 && knowReset.val === '', knowReset.n + ' 条');
  await click('#s-check [data-act=knowledgeOpen]');
  await sleep(600);
  const explainOpen = JSON.parse(await evalJS(`JSON.stringify({
    ovl: document.querySelector('#ovl').classList.contains('on'),
    title: (document.querySelector('#ovlTitle')||{}).textContent || '',
    src: !!document.querySelector('#ovlBody [data-explain-src]'),
    card: !!document.querySelector('#ovlBody .ans-card'),
    cardSrc: ((document.querySelector('#ovlBody .ans-card')||{}).dataset||{}).src || '',
    checkOn: document.querySelector('#s-check').classList.contains('on')
  })`));
  check(
    '点一条知识点 → 打开「这条知识是什么」浮层，有原文 + AI 说明',
    explainOpen.ovl && explainOpen.title.includes('这条知识是什么') && explainOpen.src && explainOpen.card && explainOpen.checkOn,
    JSON.stringify(explainOpen).slice(0, 160),
  );
  check('离线自检下 AI 说明走本地降级（data-src=local），不装作联网回答', explainOpen.cardSrc === 'local', explainOpen.cardSrc);
  await click('[data-act=ovlClose]');

  await evalJS(`window.__shike.openOverlay('timeline'); 1`);
  await sleep(300);
  const tl = await text('#ovlBody');
  check('时间轴不再有整行图例与覆盖审计块', !/图例|低于 60%|疑似缺页|整讲/.test(tl));
  check('时间轴的每段只有标题 + 一行出处', /板书 · 第 \d+ 页/.test(tl));
  await click('[data-act=ovlClose]');

  await nav('review');
  const rv = await text('#s-review');
  check('复习页不再显示盒号与「五盒推进」', !/第 ?\d ?盒|五盒推进|接着还有/.test(rv));
  check('复习页只留一张到期卡 + 一句「问这一讲」', /问这一讲/.test(rv));

  // ---- 3. 复习：翻面 → 记得 → 升盒 ----
  await nav('review');
  check('复习页有到期的记忆卡', (await evalJS(`!!document.querySelector('#s-review .memcard')`)) === true);
  check('没翻面时看不到打分按钮', (await evalJS(`!!document.querySelector('#s-review .face-back button[data-act=grade]') && getComputedStyle(document.querySelector('#s-review .face-back')).display !== 'none'`)) === false);

  const boxBefore = await evalJS(`window.__shike.state.cards.filter(function(c){return c.dueMs<=window.__shike.state.nowMs})[0].box`);
  await click('#s-review .memcard');
  check('点卡片会翻面', (await evalJS(`!!document.querySelector('#s-review .memcard.flipped')`)) === true);
  await click('#s-review [data-act=grade][data-ok="1"]');
  const boxAfter = await evalJS(`window.__shike.state.cards.filter(function(c){return c.graded==='记得'})[0].box`);
  check(`「记得」→ 盒号 ${boxBefore} → ${boxBefore + 1}`, boxAfter === boxBefore + 1, 'box=' + boxAfter);
  const gapDays = await evalJS(`(function(){var c=window.__shike.state.cards.filter(function(x){return x.graded==='记得'})[0];return Math.round((c.dueMs-window.__shike.state.nowMs)/86400000);})()`);
  check('「记得」→ 到期推到十几天后', gapDays >= 13 && gapDays <= 16, gapDays + ' 天');
  check('打完分那张卡就不在到期位了', (await evalJS(`!!document.querySelector('#s-review .memcard')`)) === false);

  // ---- 4. 记一条：右下角 → 拍板书 → 钉锚点 ----
  await nav('today');
  const before = JSON.parse(await evalJS(`JSON.stringify({a:window.__shike.state.anchors.length,p:window.__shike.state.pendingOps})`));
  await click('[data-act=insert]');
  check('点右下角「记一条」弹出三个圆钮', (await evalJS(`!!document.querySelector('#sheetMask.on .capture-row')`)) === true);
  const capText = await text('#sheetBody');
  check('上课堂面板不出现设计者术语（时基 / 声学 / 对齐 / 置信 / 42:18 / 34:00）', !/时基|声学|对齐|置信|42:18|34:00/.test(capText), capText.replace(/\s+/g, ' ').slice(0, 60));
  await click('[data-act=sheetSwitch][data-kind=photo]');
  check('切到「拍板书」面板', /拍板书/.test(await text('#sheetBody')));
  check('有「拍一张 / 从相册选」的入口（不再画占位图）', (await evalJS(`!!document.querySelector('[data-act=pickPhoto]') && !document.querySelector('.board-thumb')`)) === true);
  await click('[data-act=sheetOk][data-kind=photo]');
  const noPhoto = JSON.parse(await evalJS(`JSON.stringify({a:window.__shike.state.anchors.length,toast:document.querySelector('#toast').textContent})`));
  check('没选到照片就按「确认」→ 不钉锚点，只提示', noPhoto.a === before.a && /先拍一张/.test(noPhoto.toast), `${noPhoto.a}/${before.a} · ${noPhoto.toast.slice(0, 16)}`);
  // 用页面里画的一张小图代替相机（headless 调不起真相机；逻辑与真拍照一致）
  await evalJS(`(function(){var c=document.createElement('canvas');c.width=64;c.height=48;var x=c.getContext('2d');x.fillStyle='#dce4f7';x.fillRect(0,0,64,48);x.fillStyle='#1b3b6f';x.fillRect(8,8,40,6);window.__shike.setPendingPhoto(c.toDataURL('image/jpeg',0.8));return 1})()`);
  check('选了照片 → 预览出现', (await evalJS(`(function(){var p=document.querySelector('#photoPreview');return !!p && p.hidden===false && p.src.indexOf('data:image/jpeg')===0})()`)) === true);
  await click('[data-act=sheetOk][data-kind=photo]');
  const after4 = JSON.parse(await evalJS(`JSON.stringify({a:window.__shike.state.anchors.length,p:window.__shike.state.pendingOps,thumb:(window.__shike.state.anchors[window.__shike.state.anchors.length-1]||{}).thumb||''})`));
  check('确认这一页 → 锚点 +1（带缩略图）', after4.a === before.a + 1 && after4.thumb.indexOf('data:image/jpeg') === 0, `${before.a} → ${after4.a}, thumb=${after4.thumb.slice(0, 16)}`);
  check('同时记一条待同步改动', after4.p === before.p + 1, `${before.p} → ${after4.p}`);
  check('新锚点落在停下的 34:00（不是手掐的时间）', (await evalJS(`window.__shike.state.anchors.some(function(x){return x.tMs===window.__shike.state.scene.endMs&&x.page===13&&!!x.thumb})`)) === true);

  // ---- 4b. 记一句：真录音 → 停 → 只录音不写字也能保存（不许再出现 pendingAudio 空指针）----
  // headless 没有麦克风；用 oscillator 造一条 MediaStream，后面仍走产品自己的 MediaRecorder + 保存路径
  await evalJS(`(function(){
    var md = navigator.mediaDevices || {};
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: Object.assign(md, {
      getUserMedia: async function () {
        var ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') await ctx.resume();
        var osc = ctx.createOscillator();
        var dest = ctx.createMediaStreamDestination();
        osc.connect(dest);
        osc.start();
        window.__fakeRec = { ctx: ctx, osc: osc };
        return dest.stream;
      }
    }) });
    return 1;
  })()`);
  const notesBefore = await evalJS(`window.__shike.state.notes.length`);
  await click('[data-act=insert]');
  await click('[data-act=sheetSwitch][data-kind=note]');
  check('「记一句」面板有真录音入口', (await evalJS(`!!document.querySelector('#recBtn')`)) === true);
  await evalJS(`(function(){
    window.__nativeMediaRecorder = window.MediaRecorder;
    window.__recStartAttempts = [];
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      constructor(stream, options) { this.stream=stream; this.mimeType=(options&&options.mimeType)||''; this.state='inactive'; }
      start() {
        window.__recStartAttempts.push(this.mimeType || 'default');
        if (this.mimeType.indexOf('audio/webm') === 0) throw new Error('simulated unsupported encoder');
        this.state='recording';
      }
      stop() {
        this.state='inactive';
        const data = new Blob(['audio test'], { type: this.mimeType || 'audio/mock' });
        if (this.ondataavailable) this.ondataavailable({ data: data });
        if (this.onstop) this.onstop();
      }
    };
    return 1;
  })()`);
  await click('#recBtn');
  await sleep(120);
  const fallback = JSON.parse(await evalJS(`JSON.stringify({
    state:(document.querySelector('#recState')||{}).textContent||'',
    attempts:window.__recStartAttempts||[]
  })`));
  check('MediaRecorder.start 首选编码失败后自动尝试下一种', /正在录/.test(fallback.state) && fallback.attempts.length >= 2 && fallback.attempts[0] === 'audio/webm;codecs=opus' && fallback.attempts[1] === 'audio/mp4', JSON.stringify(fallback.attempts));
  await click('#recBtn');
  await sleep(100);
  await evalJS(`(function(){
    window.MediaRecorder = window.__nativeMediaRecorder;
    window.__nativeAudio = window.Audio;
    window.Audio = class {
      constructor() { this.paused=true; this.currentTime=0; this.error={code:4}; }
      play() { this.paused=false; setTimeout(() => { this.paused=true; if (this.onerror) this.onerror(); }, 0); return Promise.resolve(); }
      pause() { this.paused=true; }
      removeAttribute() { this.src=''; }
      load() {}
      canPlayType() { return ''; }
    };
    return 1;
  })()`);
  await click('#recPlay');
  await sleep(120);
  const playError = JSON.parse(await evalJS(`JSON.stringify({
    state:(document.querySelector('#recState')||{}).textContent||'',
    toast:(document.querySelector('#toast')||{}).textContent||''
  })`));
  check('试听解码失败给出下一步提示但保留转文字选项', /解不开/.test(playError.state) && /仍可转文字/.test(playError.toast), `${playError.state} · ${playError.toast}`);
  await evalJS(`window.Audio = window.__nativeAudio; 1`);
  await click('#recBtn');
  await sleep(700);
  const recOn = JSON.parse(await evalJS(`JSON.stringify({ state: (document.querySelector('#recState') || {}).textContent || '', btn: (document.querySelector('#recBtn') || {}).textContent || '' })`));
  check('点「录一句」后开始计时、按钮变「停」', /正在录/.test(recOn.state) && /停/.test(recOn.btn), recOn.state.slice(0, 20));
  await click('#recBtn');
  await sleep(600);
  const recStopped = JSON.parse(await evalJS(`JSON.stringify({
    tools: (function(){ var e=document.querySelector('#recTools'); return e ? getComputedStyle(e).display : ''; })(),
    asr: !!document.querySelector('#recAsr'),
    play: !!document.querySelector('#recPlay'),
    state: (document.querySelector('#recState') || {}).textContent || ''
  })`));
  check('停录后出现「试听 / 转文字」两个入口', recStopped.tools !== 'none' && recStopped.asr && recStopped.play && /可试听|转文字/.test(recStopped.state), recStopped.state.slice(0, 24));
  await evalJS(`window.__origAsr = window.ShikeRecog.asrBlob; window.ShikeRecog.asrBlob = async () => ({ text: '三个条件逐条解释', ms: 5, engine: 'stub' }); document.querySelector('#recAsr').click(); 1`);
  await sleep(250);
  const recText = await evalJS(`(document.querySelector('#sheetBody textarea') || {}).value || ''`);
  await evalJS(`window.ShikeRecog.asrBlob = window.__origAsr; (document.querySelector('#sheetBody textarea') || {}).value = ''; 1`);
  check('录音能转成文字填进笔记', recText === '三个条件逐条解释', recText.slice(0, 30));
  await evalJS(`document.querySelector('[data-act=sheetOk][data-kind=note]').click(); 1`);
  await sleep(300);
  const recSaved = JSON.parse(await evalJS(`JSON.stringify({
    count: window.__shike.state.notes.length,
    last: window.__shike.state.notes[window.__shike.state.notes.length - 1] || {},
    toast: (document.querySelector('#toast') || {}).textContent || '',
    sheetOn: document.querySelector('#sheetMask').classList.contains('on')
  })`));
  check('只录音不写字按「记下」也能保存，秒数不丢', recSaved.count === notesBefore + 1 && recSaved.last.sec > 0 && !recSaved.sheetOn, `notes=${notesBefore}→${recSaved.count} sec=${recSaved.last.sec || 0}`);
  check('保存提示明说原声不保存', /原声不保存/.test(recSaved.toast), recSaved.toast.slice(0, 30));

  // ---- 4c. 录音竞态回归：连点「停」/ 全部编码失败 / 迟到的旧播放器事件 ----
  const openNote = async () => {
    await click('[data-act=insert]');
    await click('[data-act=sheetSwitch][data-kind=note]');
  };

  // ① stop() 立刻变 inactive、data/stop 延迟派发；连点「停」只能 stop 一次，且最后仍拿到这一段录音
  await openNote();
  await evalJS(`(function(){
    window.__stopCalls = 0;
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      constructor(stream, options) { this.stream=stream; this.mimeType=(options&&options.mimeType)||'audio/mock'; this.state='inactive'; }
      start() { this.state='recording'; }
      stop() {
        window.__stopCalls += 1;
        this.state='inactive';
        var self = this;
        setTimeout(function(){
          if (self.ondataavailable) self.ondataavailable({ data: new Blob(['late audio'], { type: 'audio/mock' }) });
          if (self.onstop) self.onstop();
        }, 60);
      }
    };
    return 1;
  })()`);
  await click('#recBtn');
  await sleep(250);
  await evalJS(`(function(){var b=document.querySelector('#recBtn'); b.click(); b.click(); b.click(); return 1})()`);
  await sleep(350);
  const dbl = JSON.parse(await evalJS(`JSON.stringify({
    stops: window.__stopCalls || 0,
    tools: (function(){ var e=document.querySelector('#recTools'); return e ? getComputedStyle(e).display : 'none'; })(),
    state: (document.querySelector('#recState')||{}).textContent || ''
  })`));
  check('连点「停」只收尾一次，录音仍能落成待处理片段', dbl.stops === 1 && dbl.tools !== 'none' && /可试听/.test(dbl.state), `stop×${dbl.stops} · ${dbl.state.slice(0, 24)}`);

  // ② 已有待处理录音时所有编码都起不来：旧录音的试听/转文字入口不能被收走，按钮回到「重录」
  await evalJS(`(function(){
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      constructor(stream, options) { this.stream=stream; this.mimeType=(options&&options.mimeType)||'audio/mock'; this.state='inactive'; }
      start() { throw new Error('simulated: every encoder fails'); }
      stop() { this.state='inactive'; }
    };
    return 1;
  })()`);
  await click('#recBtn');
  await sleep(300);
  const allFail = JSON.parse(await evalJS(`JSON.stringify({
    btn: (document.querySelector('#recBtn')||{}).textContent || '',
    tools: (function(){ var e=document.querySelector('#recTools'); return e ? getComputedStyle(e).display : 'none'; })(),
    asr: !!document.querySelector('#recAsr'),
    state: (document.querySelector('#recState')||{}).textContent || ''
  })`));
  check('全部编码启动失败时保留上一段录音的入口，按钮回到「重录」', /重录/.test(allFail.btn) && allFail.tools !== 'none' && allFail.asr && /上一段还在/.test(allFail.state), `${allFail.btn.trim()} · ${allFail.state.slice(0, 26)}`);
  await evalJS(`window.MediaRecorder = window.__nativeMediaRecorder; 1`);
  await click('#recBtn');
  await sleep(700);
  check('失败之后还能再发起一次录音', /正在录/.test(await text('#recState')), (await text('#recState')).slice(0, 20));
  await click('#recBtn');
  await sleep(600);

  // ③ A 段试听被停掉后，它的 error/ended 迟到：不能停掉正在播的 B，也不能改按钮
  await evalJS(`(function(){
    window.__nativeAudio = window.Audio;
    window.__audioInst = [];
    window.Audio = class {
      constructor() { this.paused=true; this.currentTime=0; this.src=''; window.__audioInst.push(this); }
      play() { this.paused=false; return Promise.resolve(); }
      pause() { this.paused=true; }
      removeAttribute() { this.src=''; }
      load() {}
      canPlayType() { return ''; }
    };
    return 1;
  })()`);
  await click('#recPlay');
  await sleep(120);
  await evalJS(`(function(){ var a=window.__audioInst[0]; window.__staleA={ ended: a && a.onended, error: a && a.onerror }; return 1 })()`);
  await click('#recPlay');
  await sleep(80);
  await click('#recPlay');
  await sleep(120);
  await evalJS(`(function(){ var h=window.__staleA||{}; if (h.error) h.error(); if (h.ended) h.ended(); return 1 })()`);
  await sleep(120);
  const stale = JSON.parse(await evalJS(`JSON.stringify({
    n: (window.__audioInst||[]).length,
    bPaused: (window.__audioInst[1]||{}).paused,
    label: (document.querySelector('#recPlay')||{}).textContent || '',
    state: (document.querySelector('#recState')||{}).textContent || ''
  })`));
  check('旧试听的迟到 error/ended 不会打断新一段试听', stale.n === 2 && stale.bPaused === false && /停/.test(stale.label) && !/解不开/.test(stale.state), `播放器×${stale.n} · ${stale.label.trim()} · ${stale.state.slice(0, 20)}`);
  await evalJS(`window.Audio = window.__nativeAudio; 1`);
  await evalJS(`document.querySelector('[data-act=sheetClose]').click(); 1`);
  await sleep(150);

  // ---- 5. 我的：导出 / 接力包体积 ----
  await nav('mine');
  const mineRows = await evalJS(`document.querySelectorAll('#s-mine .listrow').length`);
  check('「我的」列出导出、导入、「怎么看这些」', mineRows >= 3, mineRows + ' 行');
  check('「我的」不再摆覆盖率与未同步条数', !/未同步|覆盖 ?\d+%/.test(await text('#s-mine')));
  const packKb = await evalJS(`window.SK.packHandoff(window.__shike.state, window.__shike.state.nowMs).sizeKb`);
  check('接力包 < 2 KB（只带索引，不带录音）', packKb < 2, packKb.toFixed(2) + ' KB');
  await click('[data-act=export]');
  check('点「导出这一讲」→ 生成 .md 档案', /\.md/.test(await evalJS(`(window.__shike.state.exported||{}).name || ''`)));

  // ---- 6. 「怎么看这些」：点开才看，每屏一段 ----
  await evalJS(`window.__shike.openOverlay('how'); 1`);
  check('「怎么看这些」开着，只解释这一屏', (await evalJS(`document.querySelectorAll('#ovlBody .card p.body').length`)) >= 2);
  await click('[data-act=ovlClose]');

  // ---- 7. 搜索 / 课程库 / 报告 / 垃圾箱 / 设置 ----
  // 搜索浮层目前没有页面入口（今天是「拾课」首屏），这里直接用调试口打开它，验它本身没坏。
  await nav('today');
  await evalJS(`window.__shike.openOverlay('search'); 1`);
  await sleep(200);
  check('搜索浮层能打开，带输入框和类型筛选', (await evalJS(`document.querySelector('#ovl').classList.contains('on') && !!document.querySelector('#qInput') && document.querySelectorAll('#ovlBody [data-act=qKind]').length >= 2`)) === true);
  await evalJS(`(function(){var i=document.querySelector('#qInput');i.value='ξ';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const hits = await evalJS(`document.querySelectorAll('#qResults .hit').length`);
  check('输入「ξ」能搜到条目（边上边筛）', hits > 0, hits + ' 条');
  check('搜到的是这一讲自己的疑问/记忆卡', /疑问|记忆卡|转写/.test(await text('#qResults')));
  await click('#qResults .hit');
  await sleep(200);
  check('点一条结果会跳过去并收起搜索页', (await evalJS(`!document.querySelector('#ovl').classList.contains('on')`)) === true);

  await nav('mine');
  const libraryEntry = await evalJS(
    `!!document.querySelector('#s-mine [data-act=ovl][data-o=library]')`,
  );
  check('「我的」页有课程库入口', libraryEntry === true);
  await click('#s-mine [data-act=ovl][data-o=library]');
  await sleep(250);
  const lecN = await evalJS(`document.querySelectorAll('#ovlBody .lecrow').length`);
  check('课程库列出 3 讲（本讲 + 两讲往讲）', lecN === 3, lecN + ' 讲');
  await click('#ovlBody .lecrow');
  check('点一讲展开摘要（覆盖 / 记忆卡 / 待确认）', /覆盖/.test(await text('#ovlBody .lecsum')));
  await evalJS(`(function(){var i=document.querySelector('#lecTitle');i.value='第 8 讲 · 泰勒公式';return 1})()`);
  await click('[data-act=libAdd]');
  check('新建一讲 → 课表多一讲、状态「待上」', (await evalJS(`(function(){var s=window.__shike.state;var l=s.lectures[s.lectures.length-1];return s.lectures.length===4&&l.state==='new'&&l.n===8})()`)) === true);
  await click('[data-act=ovlClose]');

  await evalJS(`window.__shike.openOverlay('reports'); 1`);
  check('深度页里能看到报告（听清率）', /听清率/.test(await text('#ovlBody')));
  check('报告写清口径：覆盖 10 / 18 页', /10 \/ 18/.test(await text('#ovlBody')));
  check('报告画出五盒分布', (await evalJS(`document.querySelectorAll('#ovlBody .brow .meter').length`)) === 5);
  check('报告里的同步项明确标「演示占位」，不装成真的同步', /同步（演示占位）/.test(await text('#ovlBody')) && /不连接真实同步服务/.test(await text('#ovlBody')));
  await click('[data-act=ovlClose]');

  await nav('mine');
  const timetableEntry = await evalJS(
    `!!document.querySelector('#s-mine [data-act=ovl][data-o=timetable]')`,
  );
  check('「我的」页有课程表入口', timetableEntry === true);
  await click('#s-mine [data-act=ovl][data-o=timetable]');
  await sleep(300);
  await evalJS(`(function(){var b=document.querySelector('#timetableMount [data-tt-formtoggle]');if(b)b.click();return 1})()`);
  await sleep(200);
  const timetable = JSON.parse(
    await evalJS(`JSON.stringify({
      open: document.querySelector('#ovl').classList.contains('on'),
      title: (document.querySelector('#ovlTitle')||{}).textContent || '',
      shell: !!document.querySelector('#timetableMount .tt-shell'),
      form: !!document.querySelector('#timetableMount [data-tt-form]'),
      hero: !!document.querySelector('#timetableMount [data-tt-import]'),
      heroTop: (function(){var h=document.querySelector('#timetableMount .tt-import-hero');var c=document.querySelector('#timetableMount .tt-card');return !!(h&&c&&h.getBoundingClientRect().top<=c.getBoundingClientRect().top)})(),
      fallback: /课程表模块还没加载/.test((document.querySelector('#ovlBody')||{}).textContent || '')
    })`),
  );
  check(
    '点「我的 → 课程表」打开 overlay 并挂载多课程课表',
    timetable.open && timetable.title.includes('课程表') && timetable.shell && timetable.form && !timetable.fallback,
    JSON.stringify(timetable).slice(0, 140),
  );
  check('课表导入按钮在课表模块最显眼的位置（课程列表之上）', timetable.hero && timetable.heroTop, JSON.stringify(timetable).slice(0, 140));
  await evalJS(`(function(){
    var root = document.querySelector('#timetableMount');
    var set = function (name, value) {
      var el = root.querySelector('[data-tt-form] [name="' + name + '"]');
      if (!el) return false;
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    };
    set('course', '线性代数');
    set('weekday', '2');
    set('startTime', '10:00');
    set('endTime', '11:40');
    set('location', 'B203');
    root.querySelector('[data-tt-add]').click();
    return 1;
  })()`);
  await sleep(300);
  const addedCourse = JSON.parse(
    await evalJS(`JSON.stringify({
      rows: document.querySelectorAll('#timetableMount .tt-row').length,
      text: (document.querySelector('#timetableMount')||{}).textContent || '',
      open: !!document.querySelector('#timetableMount [data-tt-open]'),
      stored: (function(){try{var raw=localStorage.getItem('shike.timetable.v2')||'';return raw.indexOf('线性代数')>=0}catch(e){return false}})()
    })`),
  );
  check(
    '课表能手动加一门课（线性代数 / 周二）并写入本机存储',
    addedCourse.rows >= 1 && /线性代数/.test(addedCourse.text) && /周二/.test(addedCourse.text) && addedCourse.stored === true,
    JSON.stringify(addedCourse).slice(0, 140),
  );
  check('每门课都有「看这门课的知识」入口', addedCourse.open === true);
  await evalJS(`(function(){var b=document.querySelector('#timetableMount [data-tt-open]');if(b)b.click();return 1})()`);
  await sleep(400);
  const jumped = JSON.parse(await evalJS(`JSON.stringify({
    ovl: document.querySelector('#ovl').classList.contains('on'),
    checkOn: document.querySelector('#s-check').classList.contains('on'),
    course: (window.__shike.state.knowledge||{}).course || '',
    bar: !!document.querySelector('#s-check [data-act=knowledgeCourseClear]')
  })`));
  check('点课表里的一门课 → 跳到「知识点」并按这门课筛选', !jumped.ovl && jumped.checkOn && jumped.course.includes('线性代数') && jumped.bar, JSON.stringify(jumped).slice(0, 140));
  await evalJS(`(function(){var b=document.querySelector('#s-check [data-act=knowledgeCourseClear]');if(b)b.click();return 1})()`);
  await evalJS(`window.__shike.openOverlay('timetable'); 1`);
  await sleep(300);
  await evalJS(`(function(){var b=document.querySelector('#timetableMount [data-tt-delete]');if(b)b.click();return 1})()`);
  await sleep(300);
  const deletedCourse = JSON.parse(
    await evalJS(`JSON.stringify({
      rows: document.querySelectorAll('#timetableMount .tt-row').length,
      stored: (function(){try{var raw=localStorage.getItem('shike.timetable.v2')||'';return raw.indexOf('线性代数')>=0}catch(e){return true}})()
    })`),
  );
  check('课表能删掉刚加的课', deletedCourse.rows === 0 && deletedCourse.stored === false, JSON.stringify(deletedCourse));
  await click('[data-act=ovlClose]');

  await nav('timeline');
  const scheduleTab = JSON.parse(await evalJS(`JSON.stringify({
    on: document.querySelector('#s-timeline').classList.contains('on'),
    mount: !!document.querySelector('#s-timeline #timetableMount .tt-shell'),
    hero: !!document.querySelector('#s-timeline #timetableMount [data-tt-import]'),
    label: (document.querySelector('#tabbar [data-tab=timeline]')||{}).textContent || ''
  })`));
  check('底栏「课表」标签直接是课表屏，导入入口在首屏', scheduleTab.on && scheduleTab.mount && scheduleTab.hero, JSON.stringify(scheduleTab).slice(0, 140));

  await nav('mine');
  await evalJS(`window.__shike.openOverlay('settings'); 1`);
  await click('[data-act=setTheme][data-k=night]');
  check('设置里切到夜间 → 画框带 data-theme=night', (await evalJS(`document.querySelector('.phone').dataset.theme`)) === 'night');
  await click('[data-act=setFs][data-k=lg]');
  check('字号切「大」→ data-fs=lg', (await evalJS(`document.querySelector('.phone').dataset.fs`)) === 'lg');
  await click('[data-act=sound]');
  check('关掉提示音 → 时基从声学 0.99 退回系统 0.5', (await evalJS(`window.__shike.state.clock.conf`)) === 0.5 && (await evalJS(`window.__shike.state.clock.tier`)) === 'system');
  await click('[data-act=backup]');
  check('点「备份到文件」→ 记下备份时间', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(await evalJS(`window.__shike.state.backupAt || ''`)));
  const restored = await evalJS(`(function(){return window.__shike.applyBackup(JSON.stringify({app:'拾课',at:'2026-12-13 09:00',checklist:[{id:'c1',state:'pass'}],cards:[{id:'k1',box:2,dueMs:Date.now()+3*86400000}],prefs:{theme:'paper',fs:'md',sound:true},pendingOps:1}))})()`);
  check('从备份恢复：按 id 合上状态与盒号', restored === true && (await evalJS(`window.__shike.state.checklist[0].state`)) === 'pass' && (await evalJS(`window.__shike.state.cards[0].box`)) === 2);
  const backupClock = JSON.parse(
    await evalJS(`(function(){
      var base = (window.SHIKE_DEMO.cards || []).find(function (x) { return x.id === 'k1'; });
      var demo = window.SHIKE_DEMO;
      var want = demo.scene.startedAt + demo.scene.durationMs + 3 * 60000 + (base ? base.dueInMs : 0);
      var ok = window.__shike.applyBackup(JSON.stringify({ app: '拾课', at: '2026-12-13 09:00', checklist: [], cards: [{ id: 'k1', box: 3, dueMs: 123456789 }], prefs: { theme: 'paper', fs: 'md', sound: true } }));
      var c = window.__shike.state.cards.find(function (x) { return x.id === 'k1'; });
      return JSON.stringify({ ok: ok, box: c && c.box, dueMs: c && c.dueMs, want: want, hasDueIn: !!base });
    })()`),
  );
  check(
    '旧备份的卡片到期时间按演示时钟迁移，不沿用旧机器时间',
    backupClock.ok === true && backupClock.hasDueIn && backupClock.box === 3 && backupClock.dueMs === backupClock.want,
    JSON.stringify(backupClock),
  );
  check('恢复备份会把偏好一起带回来（夜间 → 纸白）', (await evalJS(`document.querySelector('.phone').dataset.theme`)) === 'paper');
  await click('[data-act=resetDemo]');
  check('恢复演示数据 → 清单回到 7 条、垃圾箱空', (await evalJS(`window.__shike.state.checklist.length`)) === 7 && (await evalJS(`window.__shike.state.trash.length`)) === 0);

  // ---- 8. 问这一讲：只答材料里有的 ----
  // 「问这一讲」的入口在复习页底部（今天页首屏已经改成「拾课」+ 导入入口）。
  await click('[data-tab=review]');
  await sleep(200);
  await click('#s-review [data-act=ovl][data-o=ask]');
  await sleep(200);
  check('复习页有「问这一讲」入口 → 二级页打开、输入框在', await evalJS(`!!document.querySelector('#askInput')`));
  await click('[data-act=askSeed]');
  const waitAnswer = async (re, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const txt = await evalJS(`document.querySelector('#ovlBody').innerText || ''`);
      if (re.test(txt)) return txt;
      await sleep(150);
    }
    return await evalJS(`document.querySelector('#ovlBody').innerText || ''`);
  };
  const grounded = await waitAnswer(/去原处看/);
  check('点一条建议 → 答的是这一讲里那一件（带出处与「去原处看」）', /待确认|转写|记忆卡/.test(grounded) && /去原处看/.test(grounded));
  await evalJS(`(function(){document.querySelector('#askInput').value='今天中午吃什么';document.querySelector('[data-act=askSend]').click();return 1})()`);
  const refused = await waitAnswer(/没有提到/);
  check('问材料里没有的 → 直说没有、不编', /没有提到/.test(refused));
  check('降级时界面上不出现实现细节字样', !/AI|模型|在线|后端|本地检索|演示模式/i.test(await evalJS(`document.querySelector('#ovlBody').innerText || ''`)));
  await click('[data-act=askClear]');
  check('清空 → 只剩开场说明', (await evalJS(`document.querySelectorAll('#ovlBody .bub').length`)) === 0);
  await click('[data-act=ovlClose]');

  // ---- 9. 桌面窗口：窗口再宽也必须还是「一台手机」 ----
  // ---- AI 导入：录入途中就定位重点、顺手把计划排好（不需要用户再整理） ----
  await nav('mine');
  const hasIngestEntry = await evalJS(
    `!!document.querySelector('#s-mine [data-act=ovl][data-o=ingest]')`,
  );
  check('我的页有「AI 导入」入口（图片 / PPT / 语音）', hasIngestEntry === true);
  await click('#s-mine [data-act=ovl][data-o=ingest]');
  await sleep(400);
  const idle = JSON.parse(
    await evalJS(`JSON.stringify({
      on: document.querySelector('#ovl').classList.contains('on'),
      title: (document.querySelector('#ovlHead .ttl')||{}).textContent || '',
      segs: document.querySelectorAll('#ovlBody [data-act=ingSrc]').length,
      drop: !!document.querySelector('#ovlBody [data-act=ingStart]')
    })`),
  );
  check('AI 导入打开：标题与四种来源可选', idle.on && idle.title.includes('AI 导入') && idle.segs === 4, JSON.stringify(idle));
  check('导入页有「拖进来」区域与「开始整理」', idle.drop === true);
  await click('[data-act=ingStart]');
  await sleep(1000);
  const scan = JSON.parse(
    await evalJS(`JSON.stringify({
      steps: document.querySelectorAll('#ovlBody .ing-step').length,
      on: document.querySelectorAll('#ovlBody .ing-step.on').length,
      text: (document.querySelector('#ovlBody')||{}).textContent || ''
    })`),
  );
  check('整理中：三步行（看材料/找重点/排计划）在走', scan.steps === 3 && scan.on === 1, JSON.stringify(scan).slice(0, 120));
  check('整理中：给出「约 33 秒」的等待预期，不让人干等', scan.text.includes('33 秒'));
  await evalJS(`window.__shike.ingFinish(); 1`);
  await sleep(300);
  const done = JSON.parse(
    await evalJS(`JSON.stringify({
      h1: (document.querySelector('#ovlBody h2')||{}).textContent || '',
      rows: document.querySelectorAll('#ovlBody .ing-loc').length,
      locs: Array.from(document.querySelectorAll('#ovlBody .ing-loc')).map((e) => e.textContent.trim()),
      plan: document.querySelectorAll('#ovlBody .ing-when').length,
      accept: !!document.querySelector('[data-act=ingAccept]')
    })`),
  );
  check('整理完：14 处重点全部落位', done.h1.includes('14') && done.rows === 14, done.h1 + ' rows=' + done.rows);
  check(
    '整理完：每条重点都指回具体的秒或页（不漏「刚才那段」）',
    done.locs.length === 14 && done.locs.every((t) => /^(\d+:\d{2}|p\.\d+|第 \d+ 页)$/.test(t)),
    done.locs.slice(0, 4).join(' / '),
  );
  check('整理完：计划已排进「现在 / 20:30 / 明早」', done.plan === 3 && done.accept === true);
  await click('[data-act=ingAccept]');
  await sleep(500);
  const accepted = JSON.parse(
    await evalJS(`JSON.stringify({
      today: document.querySelector('#s-today').classList.contains('on'),
      check: document.querySelector('#s-check').classList.contains('on'),
      ovl: document.querySelector('#ovl').classList.contains('on'),
      rows: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
      badge: ((document.querySelector('#tabbar [data-tab=check] .badge')||{}).textContent || '').trim(),
      points: __shike.state.ingest.points.length
    })`),
  );
  check(
    '收下之后直接落到「知识点」，导入的重点立刻可点开说明',
    accepted.check && !accepted.today && !accepted.ovl && accepted.points === 14 && accepted.rows >= 14,
    JSON.stringify(accepted).slice(0, 160),
  );
  check('收下后知识点角标 = 14（底栏「知识点」入口接住导入重点）', accepted.badge === '14', 'badge=' + accepted.badge);
  // 看过引导 + 真的收下过导入结果，今天页才会收起教学首屏、露出「再导入一节课的材料」和待办。
  const teachToday = () =>
    evalJS(`(function(){
      var s = __shike.state;
      s.seenGuide = true;
      s.ingest.saved = true;
      if (!s.ingest.points.length) {
        s.ingest.points = [{ id: 'seed-point', src: '照片', at: 'p.1', text: '种子知识点', sourceFile: '种子.jpg', conf: 0.9 }];
      }
      __shike.render();
      return 1;
    })()`);
  await evalJS(`window.__shike.setTab('today'); 1`);
  await sleep(200);
  await teachToday();
  await sleep(200);
  const todayCards = JSON.parse(
    await evalJS(`JSON.stringify({
      today: document.querySelector('#s-today').classList.contains('on'),
      banners: Array.from(document.querySelectorAll('#s-today .success-banner')).map(function (e) { return e.textContent || ''; })
    })`),
  );
  check(
    '今天页保留导入条，写明「演示完成」与「14 个知识点」',
    todayCards.today && todayCards.banners.some(function (x) { return x.includes('演示完成') && x.includes('14 个知识点'); }),
    todayCards.banners.slice(0, 2).map(function (x) { return x.slice(0, 32); }).join(' | '),
  );
  check(
    '演示导入在今天页明确标注「演示」，与真实材料文案区分',
    todayCards.banners.some(function (x) { return /演示完成/.test(x) && /演示/.test(x); }) &&
      !todayCards.banners.some(function (x) { return /导入完成/.test(x); }),
  );
  const hasTodayIngest = await evalJS(
    `!!document.querySelector('#s-today .today-demo-link[data-act=ovl][data-o=ingest]')`,
  );
  check('今天页有「先用演示材料体验」入口（打开 AI 导入）', hasTodayIngest === true);
  const quick = JSON.parse(
    await evalJS(`(function(){
      var grp = document.querySelector('#s-today .today-import[role=group]');
      var tt = document.querySelector('#s-today .tt-today');
      var banner = document.querySelector('#s-today .success-banner');
      var items = Array.from(document.querySelectorAll('#s-today .today-import-action')).map(function (b) {
        var l = b.querySelector('.today-import-label');
        var r = b.getBoundingClientRect();
        return { kind: b.getAttribute('data-kind'), label: l ? l.textContent.trim() : '', aria: b.getAttribute('aria-label') || '', h: Math.round(r.height), w: Math.round(r.width) };
      });
      return JSON.stringify({
        group: !!grp,
        title: (document.querySelector('#todayImportTitle')||{}).textContent || '',
        above: !!(grp && tt && grp.getBoundingClientRect().top >= tt.getBoundingClientRect().bottom - 1),
        below: !!(grp && banner && banner.getBoundingClientRect().top >= grp.getBoundingClientRect().bottom - 1),
        items: items
      });
    })()`),
  );
  check(
    '今天页有三个快捷导入按钮（图片 / 语音 / PPT，可见文字 + aria-label）',
    quick.group && /材料/.test(quick.title) && quick.items.length === 3 &&
      quick.items.map(function (x) { return x.kind; }).join(',') === 'photo,audio,ppt' &&
      quick.items[0].label === '图片' && quick.items[0].aria.includes('图片') &&
      quick.items[1].label === '语音' && quick.items[1].aria.includes('语音') &&
      quick.items[2].label === 'PPT' && quick.items[2].aria.includes('PPT'),
    JSON.stringify(quick.items).slice(0, 180),
  );
  check(
    '三个导入按钮排在「今天的课」之后、导入结果条之前（其余内容整体下移）',
    quick.above === true && quick.below === true,
    JSON.stringify({ above: quick.above, below: quick.below }),
  );
  check(
    '三个导入按钮够大（每个至少 72px 高、互不挤压）',
    quick.items.every(function (x) { return x.h >= 72 && x.w >= 90; }),
    quick.items.map(function (x) { return x.kind + ' ' + x.w + '×' + x.h; }).join(' / '),
  );
  const quickPick = JSON.parse(
    await evalJS(`(function(){
      var inp = document.querySelector('#ingFile');
      if (!inp) return JSON.stringify({ ok: false, seen: [] });
      var orig = inp.click;
      var seen = [];
      inp.click = function () { seen.push({ accept: inp.accept || '', multiple: inp.multiple }); };
      ['photo', 'audio', 'ppt'].forEach(function (k) {
        var b = document.querySelector('#s-today .today-import-action[data-kind="' + k + '"]');
        if (b) b.click();
      });
      inp.click = orig;
      return JSON.stringify({ ok: true, seen: seen });
    })()`),
  );
  check(
    '三个快捷按钮分别调起限定图片 / 语音 / 课件（可多选）的文件选择器',
    quickPick.ok && quickPick.seen.length === 3 &&
      quickPick.seen[0].accept.includes('image/*') &&
      quickPick.seen[1].accept.includes('audio/*') &&
      quickPick.seen[2].accept.includes('.pptx') &&
      quickPick.seen.every(function (x) { return x.multiple === true; }),
    JSON.stringify(quickPick.seen).slice(0, 160),
  );
  loaded = false;
  await send("Page.navigate", { url: `${PAGE}#ingest` });
  for (let i = 0; i < 80 && !loaded; i++) await sleep(100);
  await sleep(500);
  const deepOpen = await evalJS(
    `!!(window.__shike && window.__shike.state.overlay === "ingest")`,
  );
  check('链接 #ingest 直达导入页', deepOpen === true);
  await evalJS(`window.__shike.closeOverlay()`);
  await nav('today');

  await send('Emulation.setDeviceMetricsOverride', { width: 1910, height: 915, deviceScaleFactor: 1, mobile: false });
  await nav('today');
  const desk = JSON.parse(
    await evalJS(`JSON.stringify({
      s: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--s')),
      w: Math.round(document.querySelector('.phone').getBoundingClientRect().width),
      h: Math.round(document.querySelector('.phone').getBoundingClientRect().height),
      bleed: document.documentElement.scrollWidth > window.innerWidth
    })`),
  );
  check('1910×915 桌面：画框按窗口等比缩放（--s 略小于 1）', desk.s > 0.9 && desk.s <= 1, 's=' + desk.s);
  check('1910×915 桌面：手机宽度仍是 390 的等比，没铺满', desk.w >= 370 && desk.w <= 392, desk.w + 'px');
  check('1910×915 桌面：比例没变形、无横向溢出', Math.abs(desk.h / desk.w - 844 / 390) < 0.02 && desk.bleed === false, desk.w + '×' + desk.h);

  // ---- 10. 评审 ①：刷新 / 关页 / 换屏都不丢（本机保存） ----
  await nav('today');
  await teachToday();
  await sleep(250);
  const storeOk = await evalJS(
    `(function(){try{localStorage.setItem('__probe','1');localStorage.removeItem('__probe');return true}catch(e){return false}})()`,
  );
  check('这个浏览器允许本机保存（localStorage 可用）', storeOk === true);
  await click('#s-today [data-act=todo]');
  await sleep(250);
  await evalJS(`(function(){
    var s = __shike.state;
    s.ingest.saved = true;
    s.ingest.points = [{ id: 'check-point', src: '照片', at: 'p.5', text: '刷新后还在的知识点', sourceFile: '刷新检查.jpg', conf: 0.9 }];
    s.segments = s.segments.filter(function (x) { return x.origin !== 'ingest'; });
    __shike.render();
    return 1;
  })()`);
  await sleep(500);
  await nav('check', true);
  const keepCheck = JSON.parse(
    await evalJS(`JSON.stringify({
      title: (document.querySelector('#s-check .knowledge-head .eyebrow')||{}).textContent || '',
      rows: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
      text: (document.querySelector('#s-check')||{}).textContent || '',
      badge: ((document.querySelector('#tabbar [data-tab=check] .badge')||{}).textContent || '').trim(),
      saved: window.__shike.state.savedAt || 0,
      stored: (localStorage.getItem('shike.web.v1') || '').includes('刷新后还在的知识点')
    })`),
  );
  check(
    '刷新 / 换屏回来：知识点还在（本机存了一份）',
    keepCheck.title.includes('1 条') && keepCheck.rows === 1 && keepCheck.stored === true && keepCheck.saved > 0,
    JSON.stringify(keepCheck).slice(0, 150),
  );
  check(
    '知识点刷新后仍带来源文件、来源筛选标签与角标',
    /图片/.test(keepCheck.text) && /刷新检查\.jpg/.test(keepCheck.text) && keepCheck.badge === '1',
    'badge=' + keepCheck.badge,
  );
  await nav('today', true);
  const keep = JSON.parse(
    await evalJS(`JSON.stringify({
      done: Object.keys(window.__shike.state.todoDone).filter(function(k){return window.__shike.state.todoDone[k]}).length,
      pressed: document.querySelector('#s-today [data-act=todo]').getAttribute('aria-pressed'),
      saved: window.__shike.state.savedAt || 0
    })`),
  );
  check(
    '刷新 / 换屏回来：待办勾选还在（本机存了一份）',
    keep.done === 1 && keep.pressed === 'true' && keep.saved > 0,
    JSON.stringify(keep),
  );
  await nav('today', true);
  const again = await evalJS(
    `Object.keys(window.__shike.state.todoDone).filter(function(k){return window.__shike.state.todoDone[k]}).length`,
  );
  check('再打开一次也还在（不是只活一次）', again === 1, 'done=' + again);
  await nav('today');
  const wiped = await evalJS(`Object.keys(window.__shike.state.todoDone).length`);
  check('?reset=1 能回到演示初态（自检和“重来”都靠它）', wiped === 0, 'done=' + wiped);

  // ---- 11. 评审 ②：第一次用有 30 秒引导，看过就记住 ----
  await nav('mine');
  await click('[data-act=openGuide]');
  await sleep(300);
  const g1 = (await evalJS(`(document.querySelector('#ovlHead')||{}).innerText || ''`)).replace(/\n/g, ' ');
  check('「我的」能打开第一次引导（第 1 / 4 步）', /1 \/ 4/.test(g1), g1.slice(0, 60));
  await click('[data-act=guideNext]');
  await sleep(120);
  await click('[data-act=guideNext]');
  await sleep(120);
  await click('[data-act=guideNext]');
  await sleep(200);
  const g4 = (await evalJS(`(document.querySelector('#ovlHead')||{}).innerText || ''`)).replace(/\n/g, ' ');
  check('一步步走到第 4 步（今天 / 时间轴 / 待确认 / 复习）', /4 \/ 4/.test(g4), g4.slice(0, 60));
  await click('[data-act=guideNext]');
  await sleep(300);
  check(
    '走完自动收起，并记住「看过了」',
    (await evalJS(`window.__shike.state.seenGuide`)) === true &&
      (await evalJS(`!document.querySelector('#ovl').classList.contains('on')`)) === true,
  );
  await nav('today', true);
  const noGuide = await evalJS(`window.__shike.state.seenGuide === true && !document.querySelector('#ovl').classList.contains('on')`);
  check('下次打开不再拦住（只有第一次讲）', noGuide === true);

  // ---- 12. 空状态：做完了要告诉人去哪，不是摊一张空表 ----
  await nav('today');
  await teachToday();
  await sleep(250);
  await evalJS(
    `(function(){for(;;){var b=document.querySelector('#s-today [data-act=todo][aria-pressed=false]');if(!b)break;b.click();}return 1})()`,
  );
  await sleep(300);
  const todayDone = await text('#s-today');
  check('今天全做完 → 空状态给出下一步（复习 / 回看）', /今天的 \d+ 件都做完了/.test(todayDone) && /去复习|回看时间轴/.test(todayDone));
  await nav('check');
  const knowEmptyAgain = JSON.parse(
    await evalJS(`JSON.stringify({
      title: (document.querySelector('#s-check .knowledge-head .eyebrow')||{}).textContent || '',
      text: (document.querySelector('#s-check')||{}).textContent || '',
      rows: document.querySelectorAll('#s-check [data-act=knowledgeOpen]').length,
      badge: !!document.querySelector('#tabbar [data-tab=check] .badge'),
      importBtn: !!document.querySelector('#s-check [data-act=ovl][data-o=ingest]')
    })`),
  );
  check(
    '知识点为空 → 空状态指明去哪导入，不摊一件空表',
    knowEmptyAgain.title.includes('0 条') && knowEmptyAgain.rows === 0 && /这里还空着/.test(knowEmptyAgain.text) && knowEmptyAgain.importBtn,
    JSON.stringify(knowEmptyAgain).slice(0, 150),
  );
  check('没有知识点 → 底栏「知识点」角标消失', knowEmptyAgain.badge === false);
  await click('#s-check [data-act=ovl][data-o=ingest]');
  await sleep(250);
  check('空状态的「导入今天的材料」打开 AI 导入', /AI 导入/.test(await text('#ovlTitle')));
  await click('[data-act=ovlClose]');
  await evalJS(`window.__shike.openOverlay('settings'); 1`);
  check('设置里写明本机保存开着（刷新不丢）', /刷新不丢：开/.test(await text('#ovlBody')));
  await click('[data-act=ovlClose]');

  // ---- 13. 接力：链接可解码；先预检；点了「接上」才挪位置 ----
  await nav('mine');
  const link = await evalJS(`__shike.handoffLink()`);
  check('接力链接自带 #handoff=', typeof link === 'string' && link.includes('#handoff='));
  const at = await evalJS(`({t: __shike.state.scene.endMs, p: __shike.state.scene.currentPage})`);
  // 先把位置挪走，再用旧链接接回来：证明位置确实是从链接里读的
  await evalJS(`(__shike.state.scene.endMs = 300000, __shike.state.scene.currentPage = 1, __shike.render(), 1)`);
  await click('[data-act=import]');
  await click('[data-act=handoffMode][data-k=import]');
  await evalJS(`(function(){document.getElementById('handoffIn').value = ${JSON.stringify(link)}; return 1})()`);
  await click('[data-act=handoffRead]');
  const prev = await text('#ovlBody');
  check('读一下 → 先给预检（停在哪儿、是不是同一讲）', /停在/.test(prev) && /和这一讲是同一讲/.test(prev));
  check('读一下 → 位置还没动（要你点「接上」）', (await evalJS(`__shike.state.scene.endMs`)) === 300000);
  await click('[data-act=handoffApply]');
  const after = await evalJS(`({t: __shike.state.scene.endMs, p: __shike.state.scene.currentPage, ovl: __shike.state.overlay})`);
  check('接上 → 回到链接里写的位置', after.t === at.t && after.p === at.p);
  check('接上 → 覆盖层关掉，人还在页面上', after.ovl === null);
  const bad = await evalJS(`__shike.decodeHandoff('hello')`);
  check('贴错东西 → 说清错在哪，不装接上了', bad.ok === false && /解不开|不是/.test(bad.why));
  const other = await evalJS(`__shike.decodeHandoff(JSON.stringify({v:1, course:'别的讲', stop:{tMs:1000, page:2}}))`);
  check('不同讲的接力 → 认出来并拒绝（不挪位置）', other.ok === true && other.sameCourse === false);

  // ---- 14. 问这一讲：降级要说出来 + 下一句能接着问 ----
  await evalJS(`(__shike.state.qa.status = 'down', __shike.openOverlay('ask'), 1)`);
  const fb = await text('#ovlBody');
  check('AI 断开时明说是「本地材料」，不装成 AI', /AI 服务没连上/.test(fb) && /本地材料/.test(fb));
  check('降级时给「重试连接」，不是死路', /重试连接/.test(fb));
  await evalJS(`(function(){document.getElementById('askInput').value = '罗尔定理的 ξ 在开区间还是闭区间'; return 1})()`);
  await click('[data-act=askSend]');
  await sleep(700);
  const asked = await text('#ovlBody');
  check('答完给「接着问」的下一句', /接着问/.test(asked));
  const chipN = await evalJS(`document.querySelectorAll('[data-follow] [data-act=askSeed]').length`);
  check('下一句是完整问题（2–3 条）', chipN >= 2 && chipN <= 3);
  await click('[data-follow] [data-act=askSeed]');
  await sleep(700);
  check('点下一句真的又答了一轮', (await evalJS(`__shike.state.ask.log.length`)) >= 2);
  await evalJS(`(__shike.state.qa.status = 'ready', __shike.closeOverlay(), 1)`);

  // ---- 15. 搜索：高亮 / 相关度 / 浏览入口 ----
  await evalJS(`__shike.openOverlay('search'); 1`);
  await evalJS(`(function(){var i=document.getElementById('qInput'); i.value='罗尔'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
  await sleep(250);
  const hl = await evalJS(`document.querySelectorAll('#qResults mark[data-hl]').length`);
  check('搜索命中高亮关键词（<mark>）', hl > 0);
  check('结果写明「按相关度」而不是按条目顺序', /按相关度/.test(await text('#qResults')));
  await evalJS(`(function(){var i=document.getElementById('qInput'); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
  await sleep(250);
  const browse = await text('#qResults');
  check('空搜索给「按类型 / 按日期看讲次」的浏览入口', /按类型看/.test(browse) && /按日期看讲次/.test(browse));
  await evalJS(`(function(){var i=document.getElementById('qInput'); i.value='绝对搜不到的词xyz'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
  await sleep(200);
  const searchMiss = await text('#qResults');
  check(
    '搜索空结果说清已搜范围（本讲正文 + 往讲摘要）并给下一步，不误称只搜这一讲',
    /没找到/.test(searchMiss) && /本讲正文和往讲摘要都已搜过/.test(searchMiss) && /按类型看/.test(searchMiss) && !/只搜这一讲/.test(searchMiss),
  );
  await evalJS(`(function(){var i=document.getElementById('qInput'); i.value='板书'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
  await sleep(250);
  check('搜「板书」能找到那一段（索引里有页号）', /板书/.test(await text('#qResults')));
  check('搜「板书」时按相关度看', /按相关度/.test(await text('#qResults')));
  await evalJS(`(function(){var i=document.getElementById('qInput'); i.value='链式法则'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
  await sleep(250);
  const cross = await text('#qResults');
  check('搜「链式法则」能搜到往讲摘要并标注讲次', /往讲/.test(cross) && /第 6 讲 · 导数与微分/.test(cross) && /链式法则/.test(cross));
  const crossHl = await evalJS(`document.querySelectorAll('#qResults mark[data-hl]').length`);
  check('往讲摘要命中也高亮', crossHl > 0);
  await click('#qResults .hit');
  await sleep(200);
  check('点往讲结果打开课程库', /课程库/.test(await text('#ovlTitle')) && (await evalJS(`document.querySelector('#ovl').classList.contains('on')`)) === true);
  const crossOpen = await evalJS(`JSON.stringify({expanded: !!document.querySelector('.lecrow[data-id="L6"][aria-expanded="true"]'), digest: (document.querySelector('.lecdigest')||{}).textContent||''})`);
  check('展开的往讲里能看到命中的摘要', /链式法则/.test(JSON.parse(crossOpen).digest), crossOpen.slice(0, 80));
  await click('[data-act=ovlClose]');

  // ---- 16. 可读性：置信度有字 · 小字不小于 12px · 键盘有焦点 ----
  await nav('timeline');
  const confText = await evalJS(`(function(){
    var segs = __shike.state.segments.slice();
    if (segs[0]) segs[0] = Object.assign({}, segs[0], { conf: 0.92 });
    if (segs[1]) segs[1] = Object.assign({}, segs[1], { conf: 0.62 });
    if (segs[2]) segs[2] = Object.assign({}, segs[2], { conf: 0.40 });
    __shike.state.segments = segs;
    __shike.state.railShown = 8;
    __shike.openOverlay('timeline');
    return document.querySelector('#ovlBody').textContent || '';
  })()`);
  const tlText = await text('#ovlBody');
  check('没听清的那段有字（低可信/中可信），不只靠颜色', /低可信|中可信/.test(tlText));
  check(
    '时间轴每段都写清可信档：高可信 / 中可信 / 低可信文字都在',
    /高可信/.test(confText) && /中可信/.test(confText) && /低可信/.test(confText) && !/低置信|低置信段|盒号/.test(confText),
  );
  const leakText = await evalJS(`(function(){
    var out = [];
    ['today', 'timeline', 'check', 'review', 'mine'].forEach(function (tab) {
      __shike.setTab(tab);
      var el = document.querySelector('#s-' + tab);
      if (el) out.push(el.innerText || '');
    });
    __shike.setTab('timeline');
    __shike.openOverlay('timeline');
    var b = document.querySelector('#ovlBody');
    if (b) out.push(b.innerText || '');
    return out.join('\\n');
  })()`);
  check('五个主屏与时间轴不出现「低置信 / 低置信段 / 盒号」等内部词', !/低置信|低置信段|盒号/.test(leakText));
  const fs1 = await evalJS(`parseFloat(getComputedStyle(document.querySelector('#ovlBody .rail .meta')).fontSize)`);
  check('小字不小于 12px', fs1 >= 12);
  const minFs = await evalJS(`(function(){
    var min = 99, where = '';
    document.querySelectorAll('body *').forEach(function (el) {
      if (!el.getClientRects().length) return;
      var hasText = false;
      for (var i = 0; i < el.childNodes.length; i++) {
        var n = el.childNodes[i];
        if (n.nodeType === 3 && n.textContent.trim()) { hasText = true; break; }
      }
      if (!hasText) return;
      var cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') return;
      var fs = parseFloat(cs.fontSize);
      if (fs && fs < min) { min = fs; where = (el.className || el.tagName) + ' / ' + el.textContent.trim().slice(0, 12); }
    });
    return JSON.stringify({ min: min, where: where });
  })()`);
  const mf = JSON.parse(minFs);
  check('全屏可见文字最小字号 ≥ 12px', mf.min >= 12, mf.min + 'px · ' + mf.where);
  // 真的用 Tab 走一步：焦点框只在键盘操作时出现，所以这里发键盘事件而不是 .focus()
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const ol = await evalJS(`(function(){var e=document.activeElement; return e && e !== document.body ? getComputedStyle(e).outlineStyle : 'no-focus';})()`);
  check('键盘 Tab 走到哪，哪就有焦点框', ol !== 'none' && ol !== 'no-focus');

  // ---- 17. 长讲座：先渲染 8 段，按需再展开 ----
  const firstN = await evalJS(`(function(){
    var segs = __shike.state.segments; var proto = segs[0]; var arr = [];
    for (var i = 0; i < 30; i++) arr.push(Object.assign({}, proto, {startMs: i*60000, endMs: (i+1)*60000, text: '第 ' + (i+1) + ' 段：' + proto.text.slice(0, 8)}));
    __shike.state.segments = arr; __shike.state.railShown = 8; __shike.state.railLastTop = 0;
    __shike.openOverlay('timeline');
    return document.querySelectorAll('#ovlBody .rail').length;})()`);
  check('30 段的讲座先渲染 8 段（不一次摊 30 张卡）', firstN === 8, firstN + ' 段');
  await click('#ovlBody [data-act=railMore]');
  const secondN = await evalJS(`document.querySelectorAll('#ovlBody .rail').length`);
  check('「再展开」按需加载下一批', secondN === 16, secondN + ' 段');

  // 1000 段压力：首屏只渲染 8 段，滚到底自动加载下一批
  const stress = await evalJS(`(function(){
    var segs = __shike.state.segments; var proto = segs[0]; var arr = [];
    for (var i = 0; i < 1000; i++) arr.push(Object.assign({}, proto, { startMs: i * 1000, endMs: (i + 1) * 1000, text: '第 ' + (i + 1) + ' 段：' + proto.text.slice(0, 8) }));
    __shike.state.segments = arr; __shike.state.railShown = 8; __shike.state.railLastTop = 0;
    var t0 = performance.now(); __shike.openOverlay('timeline'); var ms = Math.round((performance.now() - t0) * 10) / 10;
    return JSON.stringify({ n: document.querySelectorAll('#ovlBody .rail').length, ms: ms, total: __shike.state.segments.length });
  })()`);
  const st = JSON.parse(stress);
  check('1000 段时间轴首屏仍只渲染 8 段', st.n === 8 && st.total === 1000, st.n + '/1000 · ' + st.ms + 'ms');
  check('1000 段首屏渲染不卡（< 500ms）', st.ms < 500, st.ms + 'ms');
  const autoN = await evalJS(`(async function(){
    var v = document.querySelector('#ovlBody'); v.scrollTop = v.scrollHeight;
    v.dispatchEvent(new Event('scroll', { bubbles: true }));
    await new Promise(function (r) { setTimeout(r, 160); });
    return document.querySelectorAll('#ovlBody .rail').length;
  })()`);
  check('滚到底部自动继续展开下一批', autoN > 8, autoN + ' 段');
  await evalJS(`window.__shike.closeOverlay(); 1`);
  await nav('timeline');

  // ---- 18. 评审回归：统一时钟 / 课程库入口 / 刷新不丢 / 焦点不逃 / 底部不遮 ----
  await nav('today');
  await teachToday();
  await sleep(250);
  const demoClock = await evalJS(`(function(){return [
    Math.round(__shike.state.nowMs - __shike.state.scene.startedAt),
    (document.querySelector('#sbTime')||{}).textContent.trim(),
    (document.querySelector('#s-today .row.between .eyebrow')||{}).textContent.trim(),
  ];})()`);
  check('演示时钟固定在下课后 3 分钟（46m + 3m）', demoClock[0] === 49 * 60000);
  check('状态栏时间是 08:49，不是真实时间', demoClock[1] === '08:49', demoClock[1]);
  check('今天页眉写明周几、08:00 与课程名', /周四/.test(demoClock[2]) && /08:00/.test(demoClock[2]) && /高等数学/.test(demoClock[2]), demoClock[2]);

  const iconLabels = await evalJS(`(function(){
    return Array.from(document.querySelectorAll('#s-today .row.between > .row .iconbtn')).map(function(b){
      var label = b.querySelector('.iconbtn-label');
      var cs = label ? getComputedStyle(label) : null;
      return {
        text: label ? label.textContent.trim() : '',
        visible: !!label && cs.display !== 'none' && cs.visibility !== 'hidden' && label.getBoundingClientRect().width > 0,
      };
    });
  })()`);
  check('今天页眉的图标按钮有真实可见的中文文本（不是 CSS 伪元素）', iconLabels.length === 1 && iconLabels.every((x) => x.text && x.visible), iconLabels.map((x) => x.text).join(' , '));
  // 图标按钮是 32px 的圆钮，文字标签必须排在图标右边，不能叠在图标上
  const iconOverlap = await evalJS(`(function(){
    var bad = [];
    Array.from(document.querySelectorAll('#s-today .iconbtn, #s-timeline .iconbtn')).forEach(function (b) {
      var label = b.querySelector('.iconbtn-label');
      var svg = b.querySelector('svg');
      if (!label || !svg) return;
      var a = svg.getBoundingClientRect(), c = label.getBoundingClientRect();
      if (a.width === 0 || c.width === 0) return;
      var overlap = a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1;
      if (overlap) bad.push(label.textContent.trim());
    });
    return JSON.stringify(bad);
  })()`);
  check('图标按钮的文字不压在图标上（今天页 / 课表页）', JSON.parse(iconOverlap).length === 0, iconOverlap);

  await evalJS(`(document.querySelector('#s-today .row.between .iconbtn[data-o=how]').focus(), 1)`);
  await click('#s-today .row.between .iconbtn[data-o=how]');
  await sleep(250);
  check('今天页眉可打开「怎么看这些」', /怎么看这些/.test(await text('#ovlTitle')));
  check('打开弹层后焦点进入弹层', (await evalJS(`!!document.activeElement.closest('#ovl')`)) === true);

  let trapped = true;
  for (let i = 0; i < 12; i++) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const ok = await evalJS(`!!document.activeElement.closest('#ovl')`);
    if (!ok) trapped = false;
  }
  for (let i = 0; i < 3; i++) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    const ok = await evalJS(`!!document.activeElement.closest('#ovl')`);
    if (!ok) trapped = false;
  }
  check('Tab / Shift+Tab 焦点循环，不逃出弹层', trapped);

  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(150);
  check('Esc 关闭弹层', (await evalJS(`document.querySelector('#ovl').classList.contains('on')`)) === false);
  check('关闭后焦点回到原来的入口', (await evalJS(`document.activeElement === document.querySelector('#s-today .row.between .iconbtn[data-o=how]')`)) === true);

  const bottomGap = await evalJS(`(function(){
    var sc = document.querySelector('#view');
    sc.scrollTop = sc.scrollHeight;
    var todos = document.querySelectorAll('#s-today [data-act=todo]');
    var last = todos[todos.length - 1];
    var fab = document.querySelector('.fab');
    var toast = document.querySelector('#toast');
    if (!last || !fab || !toast) return { gap: -999, fabOutside: false, toastOutside: false };
    var vr = sc.getBoundingClientRect();
    return {
      gap: vr.bottom - last.getBoundingClientRect().bottom,
      fabOutside: fab.getBoundingClientRect().top >= vr.bottom - 1,
      toastOutside: toast.getBoundingClientRect().top >= vr.bottom - 1,
    };
  })()`);
  check('滚到底后最后一条待办完整露出，不被底部操作条压住', bottomGap.gap >= 0, '间距 ' + Math.round(bottomGap.gap) + 'px');
  check('「记一条」在滚动区外，不遮挡正文', bottomGap.fabOutside === true);
  check('toast 在快速操作条内，不遮挡正文', bottomGap.toastOutside === true);

  await nav('today');
  await evalJS(`(function(){
    var s = __shike.state;
    s.seenGuide = true;
    for (var i = 0; i < 35; i++) s.notes.push({ id: 'check-note-' + i, tMs: 1000 + i, sec: 1, text: '批量笔记 ' + i });
    for (var j = 0; j < 45; j++) s.log.push({ act: 'pass', title: '批量处理记录 ' + j, at: '08:49' });
    s.notes.push({ id: 'check-note', tMs: 1000, sec: 1, text: '刷新后还在的笔记' });
    s.log.push({ act: 'pass', title: '刷新后还在的处理记录', at: '08:49' });
    s.ingest = {
      batchId: 'check-batch', phase: 'done', src: 'all', step: 3, at: 0, saved: true, demo: false,
      points: [{ text: '导入重点检查', at: 'p.3', src: 'PPT', sourceFile: '第4讲.pptx', conf: 0.82 }],
      texts: [{ kind: '课件', name: '第4讲.pptx', text: '识别文字检查', engine: 'test' }],
      plan: [{ at: '现在', text: '导入计划检查', to: 'today' }],
      real: [{ name: '第4讲.pptx', kind: 'ppt', size: 1234, dur: 0, thumb: '', rec: null }],
    };
    s.segments = s.segments.filter(function (x) { return x.origin !== 'ingest'; });
    s.todos = s.todos.filter(function (x) { return x.origin !== 'ingest'; });
    __shike.render();
    return 1;
  })()`);
  await sleep(600);
  await nav('timeline', true);
  check('刷新后随手记还在（不再 24 条截断）', (await evalJS(`__shike.state.notes.some(function (n) { return n.id === 'check-note'; })`)) === true);
  check('刷新后 35 条批量随手记都在（>30 不截断）', (await evalJS(`__shike.state.notes.filter(function (n) { return n.id && n.id.indexOf('check-note-') === 0; }).length`)) === 35);
  check('刷新后处理记录还在（不再 20 条截断）', (await evalJS(`__shike.state.log.some(function (l) { return l.title === '刷新后还在的处理记录'; })`)) === true);
  check('刷新后 45 条批量处理记录都在（>40 不截断）', (await evalJS(`__shike.state.log.filter(function (l) { return String(l.title || '').indexOf('批量处理记录 ') === 0; }).length`)) === 45);
  check('刷新后导入重点仍在时间轴', (await evalJS(`__shike.state.segments.some(function (s) { return s.origin === 'ingest' && s.sourceFile === '第4讲.pptx'; })`)) === true);
  await evalJS(`window.__shike.openOverlay('timeline'); 1`);
  await sleep(200);
  check('刷新后导入重点的来源文件直接显示在时间轴', /来源 第4讲\.pptx/.test(await text('#ovlBody')));
  await evalJS(`window.__shike.closeOverlay(); 1`);
  check('刷新后导入计划仍在待办', (await evalJS(`__shike.state.todos.some(function (t) { return t.text === '导入计划检查'; })`)) === true);
  check('刷新后识别文字仍在（供问答/搜索）', (await evalJS(`__shike.state.ingest.texts.some(function (t) { return t.text === '识别文字检查'; })`)) === true);
  await nav('today', true);
  const realToday = await text('#s-today');
  check('真实导入的今天页写成「导入完成」，不写成「演示完成」', /导入完成/.test(realToday) && !/演示完成/.test(realToday) && !/AI 刚整理完/.test(realToday));
  await nav('check', true);
  const realKnow = await text('#s-check');
  check(
    '真实导入的知识点不标「演示」，保留来源文件与知识点数量',
    /第4讲\.pptx/.test(realKnow) && !/演示/.test(realKnow) && /1 条/.test(realKnow),
  );
  await nav('today');

  // 坏 JSON：不自动覆盖，进只读保护；用户可先备份再清理
  await evalJS(`localStorage.setItem('shike.web.v1', '{broken-json')`);
  await nav('today', true);
  await sleep(600);
  const badStore = JSON.parse(await evalJS(`JSON.stringify({ blocked: __shike.state.storeBlocked, raw: localStorage.getItem('shike.web.v1') })`));
  check('坏 JSON 不被自动保存覆盖，进入只读保护', badStore.blocked === true && badStore.raw === '{broken-json');
  await nav('today');

} catch (e) {
  check('脚本执行', false, e.message);
} finally {
  try { ws && ws.close(); } catch { /* 忽略 */ }
  proc.kill();
}

if (errors.length) {
  console.log('\nJS 异常：');
  for (const e of errors) console.log('  ' + e);
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed, ${failed} failed, ${errors.length} js errors`);
process.exit(failed || errors.length ? 1 : 0);
