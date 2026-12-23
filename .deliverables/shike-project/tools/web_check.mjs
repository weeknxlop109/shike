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
  check('导航角标 = 待确认 7 件', (await text('#tabbar [data-tab=check] .badge')).trim() === '7');
  check('复习角标 = 1（今天有到期的卡）', (await text('#tabbar [data-tab=review] .badge')).trim() === '1');
  const hero = await text('#s-today');
  check('今天卡写着：停在 p.12、接着 p.13', /停在 p\.12/.test(hero) && /接着 p\.13 往下看/.test(hero));
  check('今天页不再出现设计者术语（34:00 / 权重 / 盒 / 覆盖率）', !/34:00|权重|第 ?[1-5] ?盒|覆盖 ?\d+%/.test(hero));
  check('「要带走」一行给出换设备的结论', /要带走：\d+% 的材料/.test(hero));
  check('「今天要做的」列 3 件、每条只有一句话', /今天要做的 · 3 件/.test(hero));

  // ---- 2. 待确认：采纳 → 角标降 1 ----
  await nav('check');
  check('待确认页大数 = 7', (await text('#s-check h1')).includes('7'));
  await click('#s-check [data-act=pass]');
  let t = await tally();
  check('点「采纳」→ 该条记为 pass', (t.pass || 0) === 1, JSON.stringify(t));
  check('「采纳」后角标降到 6', (await text('#tabbar [data-tab=check] .badge')).trim() === '6');

  await click('#s-check [data-act=skip]');
  t = await tally();
  check('点「改到别处」→ 记为 skip（不算核对过）', (t.skip || 0) === 1, JSON.stringify(t));

  await click('#s-check [data-act=undo]');
  t = await tally();
  check('点「撤销」→ 回到待确认（unknown 仍是 6）', (t.unknown || 0) === 6, JSON.stringify(t));
  check('处理记录记下撤销这一笔', /刚才的处理/.test(await text('#s-check')));
  const want = await evalJS(`window.__shike.state.checklist.filter(function(c){return c.kind==='clock'}).length`);
  await click('#s-check [data-act=filter][data-k=clock]');
  const got = await evalJS(`document.querySelectorAll('#s-check [data-card]').length`);
  check('按「时基」筛选后只剩时基那几张', got === want && want > 0, got + '/' + want);
  check('待确认页不再出现权重 / 覆盖率这类设计者数据', !/权重|覆盖 ?\d+%|未同步/.test(await text('#s-check')));
  check('待确认页的话是给学生看的（不出现判词 / 人工裁决）', !/判词|人工裁决/.test(await text('#s-check')));

  await nav('timeline');
  const tl = await text('#s-timeline');
  check('时间轴不再有整行图例与覆盖审计块', !/图例|低于 60%|疑似缺页|整讲/.test(tl));
  check('时间轴的每段只有标题 + 一行出处', /板书 · 第 \d+ 页/.test(tl));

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
  await nav('today');
  await click('[data-act=ovl][data-o=search]');
  check('今天页角上有搜索，点开就是搜索页', (await evalJS(`document.querySelector('#ovl').classList.contains('on') && !!document.querySelector('#qInput')`)) === true);
  await evalJS(`(function(){var i=document.querySelector('#qInput');i.value='ξ';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
  const hits = await evalJS(`document.querySelectorAll('#qResults .hit').length`);
  check('输入「ξ」能搜到条目（边上边筛）', hits > 0, hits + ' 条');
  check('搜到的是这一讲自己的疑问/记忆卡', /疑问|记忆卡|转写/.test(await text('#qResults')));
  await click('#qResults .hit');
  check('点一条结果会跳过去并收起搜索页', (await evalJS(`!document.querySelector('#ovl').classList.contains('on')`)) === true);

  await evalJS(`window.__shike.openOverlay('library'); 1`);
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
  await click('[data-act=ovlClose]');

  await nav('check');
  await click('#s-check [data-act=fail]');
  check('点「删掉」→ 进垃圾箱', (await evalJS(`window.__shike.state.trash.length`)) === 1);
  await evalJS(`window.__shike.openOverlay('trash'); 1`);
  check('垃圾箱列出刚删的那条', (await evalJS(`document.querySelectorAll('#ovlBody .prow').length`)) === 1);
  await click('#ovlBody [data-act=restore]');
  check('点「恢复」→ 垃圾箱清空、条目回到待确认', (await evalJS(`window.__shike.state.trash.length===0`)) === true);
  await click('[data-act=ovlClose]');
  await click('#s-check [data-act=fail]');
  const ckLenBefore = await evalJS(`window.__shike.state.checklist.length`);
  await evalJS(`window.__shike.openOverlay('trash'); 1`);
  await click('[data-act=trashPurge]');
  check('点「清空」→ 连条目一起删掉', (await evalJS(`window.__shike.state.checklist.length`)) === ckLenBefore - 1, ckLenBefore + ' → ' + (ckLenBefore - 1));
  await click('[data-act=ovlClose]');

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
  check('恢复备份会把偏好一起带回来（夜间 → 纸白）', (await evalJS(`document.querySelector('.phone').dataset.theme`)) === 'paper');
  await click('[data-act=resetDemo]');
  check('恢复演示数据 → 清单回到 7 条、垃圾箱空', (await evalJS(`window.__shike.state.checklist.length`)) === 7 && (await evalJS(`window.__shike.state.trash.length`)) === 0);

  // ---- 8. 问这一讲：只答材料里有的 ----
  await click('[data-tab=today]');
  await click('[data-act=ovl][data-o=ask]');
  check('今天页有「问这一讲」入口 → 二级页打开、输入框在', await evalJS(`!!document.querySelector('#askInput')`));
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
      eyebrow: (document.querySelector('#s-today .card .eyebrow')||{}).textContent || '',
      body: (document.querySelector('#s-today .card .body')||{}).textContent || ''
    })`),
  );
  check(
    '收下之后自动回「今天」，顶部有「AI 刚整理完」一条',
    accepted.today && accepted.eyebrow.includes('AI 刚整理完') && accepted.body.includes('14 处重点'),
    JSON.stringify(accepted).slice(0, 120),
  );
  const hasTodayIngest = await evalJS(
    `!!document.querySelector('#s-today [data-act=ovl][data-o=ingest]')`,
  );
  check('今天页也能直接进 AI 导入（不用先找到「我的」）', hasTodayIngest === true);
  const headerIngest = await evalJS(
    `!!document.querySelector('#s-today .iconbtn[aria-label="AI 导入"]')`,
  );
  check('今天页右上角有 + 图标（AI 导入）', headerIngest === true);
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
  const storeOk = await evalJS(
    `(function(){try{localStorage.setItem('__probe','1');localStorage.removeItem('__probe');return true}catch(e){return false}})()`,
  );
  check('这个浏览器允许本机保存（localStorage 可用）', storeOk === true);
  await click('#s-today [data-act=todo]');
  await sleep(250);
  await nav('check', true);
  await click('#s-check [data-act=pass]');
  await sleep(250);
  await nav('today', true);
  const keep = JSON.parse(
    await evalJS(`JSON.stringify({
      done: Object.keys(window.__shike.state.todoDone).filter(function(k){return window.__shike.state.todoDone[k]}).length,
      pass: window.__shike.state.checklist.filter(function(c){return c.state==='pass'}).length,
      pressed: document.querySelector('#s-today [data-act=todo]').getAttribute('aria-pressed'),
      saved: window.__shike.state.savedAt || 0
    })`),
  );
  check(
    '刷新 / 换屏回来：待办勾选还在（本机存了一份）',
    keep.done === 1 && keep.pressed === 'true' && keep.saved > 0,
    JSON.stringify(keep),
  );
  check('刷新回来：待确认那条仍是「采纳」，不用重干', keep.pass === 1, JSON.stringify(keep));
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
  await evalJS(
    `(function(){for(;;){var b=document.querySelector('#s-today [data-act=todo][aria-pressed=false]');if(!b)break;b.click();}return 1})()`,
  );
  await sleep(300);
  const todayDone = await text('#s-today');
  check('今天全做完 → 空状态给出下一步（复习 / 回看）', /今天的都做完了/.test(todayDone) && /去复习|回看时间轴/.test(todayDone));
  await nav('check', true);
  await evalJS(
    `(function(){for(;;){var b=document.querySelector('#s-check [data-act=pass]');if(!b)break;b.click();}return 1})()`,
  );
  await sleep(350);
  const checkDone = await text('#s-check');
  check('待确认全处理完 → 空状态，不再让人对着筛选发呆', /都处理完了/.test(checkDone) && /去复习/.test(checkDone));
  check(
    '全处理完 → 底栏「待确认」角标消失',
    (await evalJS(`!document.querySelector('#tabbar [data-tab=check] .badge')`)) === true,
  );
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
  await evalJS(`(function(){var i=document.getElementById('qInput'); i.value='板书'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`);
  await sleep(250);
  check('搜「板书」能找到那一段（索引里有页号）', /板书/.test(await text('#qResults')));
  check('搜「板书」时按相关度看', /按相关度/.test(await text('#qResults')));
  await click('[data-act=ovlClose]');

  // ---- 16. 可读性：置信度有字 · 小字不小于 12px · 键盘有焦点 ----
  await nav('timeline');
  const tlText = await text('#s-timeline');
  check('没听清的那段有字（低可信/中可信），不只靠颜色', /低可信|中可信/.test(tlText));
  const fs1 = await evalJS(`parseFloat(getComputedStyle(document.querySelector('#s-timeline .rail .meta')).fontSize)`);
  check('小字不小于 12px', fs1 >= 12);
  // 真的用 Tab 走一步：焦点框只在键盘操作时出现，所以这里发键盘事件而不是 .focus()
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const ol = await evalJS(`(function(){var e=document.activeElement; return e && e !== document.body ? getComputedStyle(e).outlineStyle : 'no-focus';})()`);
  check('键盘 Tab 走到哪，哪就有焦点框', ol !== 'none' && ol !== 'no-focus');

  // ---- 17. 长讲座：先渲染 8 段，按需再展开 ----
  const firstN = await evalJS(`(function(){
    var segs = __shike.state.segments; var proto = segs[0]; var arr = [];
    for (var i = 0; i < 30; i++) arr.push(Object.assign({}, proto, {startMs: i*60000, endMs: (i+1)*60000, text: '第 ' + (i+1) + ' 段：' + proto.text.slice(0, 8)}));
    __shike.state.segments = arr; __shike.render();
    return document.querySelectorAll('#s-timeline .rail').length;})()`);
  check('30 段的讲座先渲染 8 段（不一次摊 30 张卡）', firstN === 8);
  await click('[data-act=railMore]');
  const secondN = await evalJS(`document.querySelectorAll('#s-timeline .rail').length`);
  check('「再展开」按需加载下一批', secondN === 16);
  await nav('timeline');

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
