/**
 * 课程表专项自检：导入草稿 → 逐行修改 → 确认/撤销 → 学期按周 → 粘贴/链接/旧数据迁移。
 *
 * 用法：node tools/web_check_timetable.mjs
 * 退出码 0 = 全部通过；1 = 有断言不成立或有 JS 报错。
 * 会临时启动 qa_service（8795）和本地 fixture（8796），浏览器 CDP 用 9339。
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import http from 'node:http';
import { createRequire } from 'node:module';
import { isPrivateAddress, assertPublicHttpUrl } from './net_guard.mjs';

const require = createRequire(import.meta.url);
const P = require('../web/js/timetable_parse.js');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BROWSER_PORT = 9339;
const APP_PORT = 8795;
const FIXTURE_PORT = 8796;
const TT = '#ovlBody #timetableMount';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const errors = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
}

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Shike Test//Timetable//CN',
  'BEGIN:VEVENT',
  'UID:course-1@test',
  'SUMMARY:计算机网络',
  'LOCATION:C301',
  'DTSTART:20260907T080000',
  'DTEND:20260907T094000',
  'RRULE:FREQ=WEEKLY;COUNT=4',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:course-2@test',
  'SUMMARY:数据库原理',
  'LOCATION:D402',
  'DTSTART:20260909T100000',
  'DTEND:20260909T114000',
  'RRULE:FREQ=WEEKLY;COUNT=2',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n') + '\r\n';

const TABLE_HTML = [
  '<!doctype html><meta charset="utf-8">',
  '<table><tr><th>课程名称</th><th>星期</th><th>时间</th><th>地点</th><th>周次</th></tr>',
  '<tr><td>线性代数</td><td>周二</td><td>10:00-11:40</td><td>B203</td><td>1-8周</td></tr></table>',
].join('');

// ---- 0. 链接读取的安全边界（纯 Node，不开服务）----
check(
  '链接守卫：拦截本机、内网与保留地址',
  ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.0.5', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1'].every(isPrivateAddress),
);
check(
  '链接守卫：放行公网地址',
  ['8.8.8.8', '1.1.1.1', '203.0.114.9', '2001:4860:4860::8888'].every((ip) => !isPrivateAddress(ip)),
);
let guardCode = '';
try { await assertPublicHttpUrl('http://127.0.0.1:8796/timetable.ics'); } catch (e) { guardCode = e.code || ''; }
check('链接守卫：本机 URL 被拒绝（PRIVATE）', guardCode === 'PRIVATE', guardCode);
guardCode = '';
try { await assertPublicHttpUrl('file:///C:/x'); } catch (e) { guardCode = e.code || ''; }
check('链接守卫：非 http(s) 被拒绝（BAD_URL）', guardCode === 'BAD_URL', guardCode);

// ---- 0b. 解析器：OCR 星期表头、只读节次的网格 ----
const headerDraft = P.fromText('星期一 星期二 星期三 星期四 星期五 星期六\n高等数学 周一 08:00-09:40 A101', { kind: 'image', label: 'header' });
check('OCR 的整行星期表头不会变成假课程，且原文保留', headerDraft.rows.length === 1 && headerDraft.rows[0].input.course === '高等数学' && headerDraft.skippedLines.length === 1 && /星期一/.test(headerDraft.skippedLines[0].text), JSON.stringify(headerDraft.skippedLines));

const gridWords = [];
let gridLine = 0;
const addWord = (text, x, y) => gridWords.push({ text, x0: x, y0: y, x1: x + 30, y1: y + 20, conf: 90, line: gridLine++ });
['周一', '周二', '周三', '周四', '周五'].forEach((t, i) => addWord(t, 100 + i * 100, 20));
addWord('第1-2节', 20, 100);
addWord('第3-4节', 20, 200);
addWord('高等数学', 100, 100);
addWord('A101', 100, 120);
addWord('大学英语', 300, 200);
addWord('B203', 300, 220);
addWord('计算机', 500, 200);
const gapDraft = P.fromOcr({ text: '', words: gridWords, width: 700, height: 400 }, { label: '只读节次' });
check('网格只读得出节次时按默认作息补全钟点，生成可直接导入的草稿', gapDraft.rows.length === 3 && gapDraft.rows.every((r) => r.ok && r.input.course && r.input.weekday && r.input.startTime && r.input.endTime) && gapDraft.rows[0].input.startTime === '08:00' && gapDraft.rows[0].input.endTime === '09:40' && gapDraft.rows[2].input.startTime === '10:00' && gapDraft.rows[2].input.endTime === '11:40' && gapDraft.warnings.some((w) => /默认作息/.test(w)), JSON.stringify(gapDraft.rows.map((r) => ({ c: r.input.course, d: r.input.weekday, s: r.input.startTime, e: r.input.endTime, ok: r.ok }))));

const looseWords = gridWords.filter((w) => !/^第/.test(w.text));
const looseDraft = P.fromOcr({ text: '', words: looseWords, width: 700, height: 400 }, { label: '没有时间行' });
check('网格连时间行都没有时，按每列文字块先出可补全课程', looseDraft.rows.length === 3 && looseDraft.rows.every((r) => r.input.course && r.input.startTime === '' && r.ok === false && /上课时间/.test(r.note || '')), JSON.stringify(looseDraft.rows.map((r) => ({ c: r.input.course, d: r.input.weekday, loc: r.input.location }))));

let fixture = null;
let service = null;
let proc = null;
let ws = null;
let svcLog = '';

try {
  // ---- 1. 测试用静态内容服务 ----
  fixture = http.createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    if (pathname === '/timetable.ics') {
      res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8' });
      res.end(ICS);
      return;
    }
    if (pathname === '/table.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(TABLE_HTML);
      return;
    }
    if (pathname === '/redirect') {
      res.writeHead(302, { Location: '/timetable.ics' });
      res.end();
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  });
  await new Promise((res, rej) => { fixture.once('error', rej); fixture.listen(FIXTURE_PORT, '127.0.0.1', res); });

  // ---- 2. 本机服务（测试端口，放开内网只为让 fixture 能被读到）----
  service = spawn(process.execPath, [resolve('tools/qa_service.mjs')], {
    env: {
      ...process.env,
      SHIKE_QA_MOCK: '1',
      SHIKE_PORT: String(APP_PORT),
      SHIKE_FETCH_ALLOW_PRIVATE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  service.stdout.on('data', (d) => { svcLog += d; });
  service.stderr.on('data', (d) => { svcLog += d; });
  let healthy = false;
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${APP_PORT}/api/health`);
      if (r.ok) { healthy = true; break; }
    } catch { /* 还没起来 */ }
    await sleep(120);
  }
  if (!healthy) throw new Error('qa_service 未就绪：' + svcLog.slice(-300));

  // ---- 3. 浏览器 ----
  proc = spawn(EDGE, [
    '--headless=new',
    `--remote-debugging-port=${BROWSER_PORT}`,
    `--user-data-dir=${resolve('web/shots/.profile-check-timetable')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 100 && !target; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${BROWSER_PORT}/json/new?about:blank`, { method: 'PUT' });
      target = await r.json();
    } catch { await sleep(150); }
  }
  if (!target) throw new Error('浏览器调试端口未就绪');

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
      const line = msg.params.args.map((a) => a.value || a.description || '').join(' ');
      if (!/favicon\.ico|Failed to load resource/.test(line)) errors.push(line);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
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
  // 测试用的 file:// 场景：不占用正式 8791，而是让页面借用本次测试服务的 OCR/ASR 资产。
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.SHIKE_LOCAL_ORIGIN = 'http://127.0.0.1:${APP_PORT}';`,
  });
  await send('Emulation.setDeviceMetricsOverride', { width: 411, height: 891, deviceScaleFactor: 1, mobile: true });

  const waitFor = async (expr, timeout = 6000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await evalJS(expr)) return true; } catch { /* 页面切换中 */ }
      await sleep(100);
    }
    return false;
  };
  const sel = (s) => `${TT} ${s}`;
  const click = (s) => evalJS(`(function(){var e=document.querySelector(${JSON.stringify(s)}); if(!e) return 'missing'; e.click(); return 'ok';})()`);
  const text = (s) => evalJS(`(document.querySelector(${JSON.stringify(s)})||{}).textContent || ''`);
  const clickTT = async (s) => { const r = await click(sel(s)); await sleep(60); return r; };
  const textTT = (s) => text(sel(s));
  const fill = (s, value, type = 'input') => evalJS(`(function(){var e=document.querySelector(${JSON.stringify(s)}); if(!e) return 'missing'; e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event(${JSON.stringify(type)},{bubbles:true})); return 'ok';})()`);
  const getStore = async () => JSON.parse(await evalJS(`localStorage.getItem('shike.timetable.v2') || 'null'`));
  const readDrafts = async () => evalJS(`(function(){return Array.from(document.querySelectorAll(${JSON.stringify(sel('.tt-draft'))})).map(function(d){return {course:d.querySelector('[data-field="course"]').value,weekday:d.querySelector('[data-field="weekday"]').value,startTime:d.querySelector('[data-field="startTime"]').value,endTime:d.querySelector('[data-field="endTime"]').value,location:d.querySelector('[data-field="location"]').value,weeksText:d.querySelector('[data-field="weeksText"]').value,teacher:d.querySelector('[data-field="teacher"]').value};});})()`);
  const readRows = async () => evalJS(`(function(){return Array.from(document.querySelectorAll(${JSON.stringify(sel('.tt-row'))})).map(function(r){return r.textContent || '';});})()`);
  const readWeek = async () => {
    const s = await textTT('.tt-weeklabel b');
    const n = parseInt(String(s).replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  };
  const setFile = async (name, type, content) => {
    const r = await evalJS(`(function(){var dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(name)}, {type:${JSON.stringify(type)}}));var inp=document.querySelector(${JSON.stringify(sel('[data-tt-file]'))});if(!inp)return 'missing';inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';})()`);
    if (r === 'ok') await waitFor(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`, 5000);
    return r;
  };
  const nav = async () => {
    loaded = false;
    await send('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/?s=${Date.now()}&nolive=1&reset=1#mine` });
    for (let i = 0; i < 100 && !loaded; i += 1) await sleep(100);
    await sleep(250);
    await waitFor('!!window.__shike', 8000);
  };

  // ---- 4. 打开课表与统一导入入口 ----
  await nav();
  check('网页从本机服务打开并完成启动', (await evalJS('!!window.__shike')) === true);
  await evalJS("window.__shike.openOverlay('timetable'); 1");
  await sleep(200);
  const base = await evalJS(`(function(){var m=document.querySelector(${JSON.stringify(TT)});return {overlay:!!document.querySelector('#ovl.on'),shell:!!(m&&m.querySelector('.tt-shell')),hero:!!(m&&m.querySelector('[data-tt-import]')),file:!!(m&&m.querySelector('[data-tt-file]')),panel:!!(m&&m.querySelector('[data-tt-import-panel]'))};})()`);
  check('课表浮层打开，导入入口存在且未直接展开面板', base.overlay && base.shell && base.hero && base.file && !base.panel, JSON.stringify(base));

  await clickTT('[data-tt-import]');
  const panel = await evalJS(`(function(){var p=document.querySelector(${JSON.stringify(sel('[data-tt-import-panel]'))});if(!p)return {exists:false};return {exists:true,text:p.textContent||'',file:!!p.querySelector('[data-tt-pick-file]'),paste:!!p.querySelector('[data-tt-pastebox]'),link:!!p.querySelector('[data-tt-link-input]')};})()`);
  check('导入入口先展开方式面板（文件 / 粘贴 / 链接）', panel.exists && panel.file && panel.paste && panel.link && /选文件/.test(panel.text) && /粘贴/.test(panel.text) && /链接/.test(panel.text));

  // ---- 5. CSV：预览、逐行改错、确认、撤销 ----
  const csv = '课程名,星期,开始时间,结束时间,地点,周次,教师\n高等数学,周一,08:00,09:40,A101,1-16周,王老师\n大学英语,周三,10:00,11:40,B202,1-16周(单),李老师\n';
  check('CSV 文件导入生成预览', (await setFile('courses.csv', 'text/csv', csv)) === 'ok');
  const d0 = await readDrafts();
  const s0 = await textTT('[data-tt-preview-summary]');
  const head0 = await textTT('.tt-preview-head b');
  check('预览列出 2 行，带来源与新增统计', d0.length === 2 && d0[0].course === '高等数学' && d0[1].course === '大学英语' && /共 2 行/.test(s0) && /新增 2 条/.test(s0) && /courses\.csv/.test(head0), s0);
  check('CSV 里的周次和教师进入草稿', d0[0].weeksText === '1-16周' && d0[0].teacher === '王老师' && d0[1].weeksText === '1-16周(单)');

  await fill(sel('.tt-draft[data-idx="1"] [data-field="course"]'), '');
  const liveUi = await evalJS(`(function(){var d=document.querySelector(${JSON.stringify(sel('.tt-draft[data-idx="1"]'))});return {msg:(d.querySelector('.tt-row-msg')||{}).textContent||'',badge:(d.querySelector('.tt-status')||{}).textContent||'',ph:(d.querySelector('[data-field="startTime"]')||{}).placeholder||''};})()`);
  check('逐行改错时缺少项和“需补全”立刻刷新，时间占位写“未读出”', /缺少课程名/.test(liveUi.msg) && /需补全/.test(liveUi.badge) && liveUi.ph === '未读出', JSON.stringify(liveUi));
  await clickTT('[data-tt-confirm]');
  const invalidMsg = await textTT('.tt-message');
  check('逐行改坏后，确认被拦住并说明哪行缺什么', /还有 1 行没填对/.test(invalidMsg) && /缺少课程名/.test(invalidMsg) && !!(await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`)), invalidMsg);

  await fill(sel('.tt-draft[data-idx="1"] [data-field="course"]'), '大学英语');
  await clickTT('[data-tt-confirm]');
  const afterCsv = await evalJS(`(function(){return {rows:Array.from(document.querySelectorAll(${JSON.stringify(sel('.tt-row'))})).map(function(r){return r.textContent||'';}),undo:!!document.querySelector(${JSON.stringify(sel('[data-tt-undo]'))})};})()`);
  const stCsv = await getStore();
  check('确认后写入 2 门课，周次与教师标签可见', afterCsv.rows.length === 2 && afterCsv.rows.some((r) => r.includes('高等数学') && r.includes('1-16周') && r.includes('王老师')) && afterCsv.rows.some((r) => r.includes('大学英语') && r.includes('1-15周(单)') && r.includes('李老师')), afterCsv.rows.join(' | '));
  check('课表存为带版次的 v2 结构（含课程、无学期）', stCsv && stCsv.version === 2 && Array.isArray(stCsv.courses) && stCsv.courses.length === 2 && !stCsv.semester);
  check('确认后出现“撤销刚才那次导入”', afterCsv.undo === true);

  const gridState = await evalJS(`(function(){
    var root = document.querySelector(${JSON.stringify(TT)});
    var grid = root.querySelector('[data-tt-grid]');
    var cards = Array.from(root.querySelectorAll('[data-tt-grid] [data-tt-grid-card]')).map(function(b){
      var td = b.closest('td');
      return { course: (b.querySelector('.tt-gname')||{}).textContent || '', cell: td ? td.getAttribute('data-tt-cell') : '', text: b.textContent || '' };
    });
    var days = Array.from(root.querySelectorAll('[data-tt-grid-day]')).map(function(e){ return e.textContent || ''; });
    var table = root.querySelector('.tt-grid-table');
    var wrap = root.querySelector('.tt-grid-wrap');
    var list = root.querySelector('[data-tt-list]');
    return {
      exists: !!grid, cards: cards, days: days,
      blocks: root.querySelectorAll('[data-tt-grid-block]').length,
      listHidden: list ? getComputedStyle(list).display === 'none' : null,
      listCount: root.querySelectorAll('.tt-row').length,
      fit: table && wrap ? table.scrollWidth <= wrap.clientWidth + 1 : true
    };
  })()`);
  check('生成一张周课表：6 天 × 6 节次，课程落在正确的格子', gridState.exists && gridState.days.length === 6 && gridState.days[0] === '周一' && gridState.blocks === 6 && gridState.cards.length === 2 && gridState.cards.some((c) => c.course === '高等数学' && c.cell === '1-0') && gridState.cards.some((c) => c.course === '大学英语' && c.cell === '3-1'), JSON.stringify(gridState));
  check('周课表不横向溢出手机屏，课程明细默认收起且仍可改删', gridState.fit && gridState.listHidden === true && gridState.listCount === 2, JSON.stringify({ fit: gridState.fit, listHidden: gridState.listHidden, listCount: gridState.listCount }));
  await clickTT('[data-tt-list-toggle]');
  const listShown = await evalJS(`(function(){var l=document.querySelector(${JSON.stringify(sel('[data-tt-list]'))});return l ? getComputedStyle(l).display !== 'none' : false;})()`);
  check('点「课程明细」展开列表，改/删仍在列表里', listShown === true);
  await clickTT('[data-tt-list-toggle]');

  await clickTT('[data-tt-undo]');
  const afterUndo = await evalJS(`(function(){return {rows:document.querySelectorAll(${JSON.stringify(sel('.tt-row'))}).length,undo:!!document.querySelector(${JSON.stringify(sel('[data-tt-undo]'))})};})()`);
  const stUndo = await getStore();
  check('撤销导入：课程清空、提示和按钮一起收回', afterUndo.rows === 0 && afterUndo.undo === false && stUndo && stUndo.courses.length === 0 && /已撤销刚才那次导入/.test(await textTT('.tt-message')));

  // ---- 6. 学期：第 1 周日期 + 按周显示 ----
  await clickTT('[data-tt-semester-edit]');
  await fill(sel('[data-tt-semester-form] [name="semName"]'), '2026 秋季学期');
  await fill(sel('[data-tt-semester-form] [name="semStart"]'), '2026-09-07');
  await fill(sel('[data-tt-semester-form] [name="semTotal"]'), '20');
  await clickTT('[data-tt-semester-save]');
  const semBar = await evalJS(`(function(){var b=document.querySelector(${JSON.stringify(sel('[data-tt-sembar]'))});var w=document.querySelector(${JSON.stringify(sel('.tt-weeklabel'))});return {text:b?b.textContent:'',week:w?w.textContent:'',prev:!!document.querySelector(${JSON.stringify(sel('[data-tt-week="prev"]'))}),next:!!document.querySelector(${JSON.stringify(sel('[data-tt-week="next"]'))})};})()`);
  const stSem = await getStore();
  check('设置学期后自动落在第 14 周，显示总周数', semBar.text.includes('2026 秋季学期') && semBar.text.includes('共 20 周') && /第 14 周/.test(semBar.week) && semBar.prev && semBar.next, semBar.week);
  check('学期写入 v2 存储（名称、周一开始日、总周数）', stSem && stSem.semester && stSem.semester.name === '2026 秋季学期' && stSem.semester.startDate === '2026-09-07' && stSem.semester.totalWeeks === 20);

  // ---- 7. 手动加每周课，为按周筛选做对照 ----
  await clickTT('[data-tt-formtoggle]');
  await fill(sel('[data-tt-form] [name="course"]'), '体育');
  await fill(sel('[data-tt-form] [name="weekday"]'), '4', 'change');
  await fill(sel('[data-tt-form] [name="startTime"]'), '14:00');
  await fill(sel('[data-tt-form] [name="endTime"]'), '15:40');
  await fill(sel('[data-tt-form] [name="location"]'), '操场');
  await clickTT('[data-tt-add]');
  const addRows = await readRows();
  const stAdd = await getStore();
  check('手动加课保留学期，并标成“每周”', addRows.length === 1 && addRows[0].includes('体育') && addRows[0].includes('每周') && stAdd.courses.length === 1 && !!stAdd.semester);

  // ---- 8. ICS 文件：按学期换算周次 + 按周筛选 ----
  await clickTT('[data-tt-import]');
  check('ICS 文件导入生成预览', (await setFile('timetable.ics', 'text/calendar', ICS)) === 'ok');
  const dIcs = await readDrafts();
  check('ICS 的每周重复按学期换算成周次', dIcs.length === 2 && dIcs[0].course === '计算机网络' && dIcs[0].weekday === '1' && dIcs[0].startTime === '08:00' && dIcs[0].location === 'C301' && dIcs[0].weeksText === '1-4周' && dIcs[1].course === '数据库原理' && dIcs[1].weekday === '3' && dIcs[1].weeksText === '1-2周', JSON.stringify(dIcs));
  await clickTT('[data-tt-confirm]');
  const stIcs = await getStore();
  const week14 = await readRows();
  check('导入有周次的课：当前第 14 周只显示每周课，存储保留 3 门', week14.length === 1 && week14[0].includes('体育') && stIcs.courses.length === 3);

  await clickTT('[data-tt-week="all"]');
  const allRows = await readRows();
  check('切到“全部周”能看到 3 门课及其周次标签', allRows.length === 3 && allRows.some((r) => r.includes('计算机网络') && r.includes('1-4周')) && allRows.some((r) => r.includes('数据库原理') && r.includes('1-2周')) && allRows.some((r) => r.includes('体育') && r.includes('每周')), allRows.join(' | '));

  const allGrid = await evalJS(`(function(){
    var root = document.querySelector(${JSON.stringify(TT)});
    return Array.from(root.querySelectorAll('[data-tt-grid] [data-tt-grid-card]')).map(function(b){
      var td = b.closest('td');
      return { course: (b.querySelector('.tt-gname')||{}).textContent || '', cell: td ? td.getAttribute('data-tt-cell') : '', weeks: (b.querySelector('.tt-gweeks')||{}).textContent || '' };
    });
  })()`);
  check('“全部周”的周课表也在课卡上标周次', allGrid.length === 3 && allGrid.some((c) => c.course === '计算机网络' && c.cell === '1-0' && c.weeks === '1-4周') && allGrid.some((c) => c.course === '数据库原理' && c.cell === '3-1' && c.weeks === '1-2周') && allGrid.some((c) => c.course === '体育' && c.cell === '4-2' && c.weeks === '每周'), JSON.stringify(allGrid));

  await clickTT('[data-tt-week="today"]');
  let week = await readWeek();
  check('“本周”按钮回到自动周（第 14 周）', week === 14, String(week));
  while (week != null && week > 1) {
    await clickTT('[data-tt-week="prev"]');
    week = await readWeek();
  }
  const week1Rows = await readRows();
  const prevDisabled = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-week="prev"]'))}).disabled`);
  check('翻到第 1 周：三门课都在，上一周按钮禁用', week === 1 && week1Rows.length === 3 && prevDisabled, String(week));
  for (let i = 0; i < 3; i += 1) await clickTT('[data-tt-week="next"]');
  const week4 = await readWeek();
  const week4Rows = await readRows();
  check('第 4 周：计算机网络 + 体育，数据库原理已不在', week4 === 4 && week4Rows.length === 2 && week4Rows.some((r) => r.includes('计算机网络')) && week4Rows.some((r) => r.includes('体育')) && !week4Rows.some((r) => r.includes('数据库原理')), String(week4));
  await clickTT('[data-tt-week="next"]');
  const week5 = await readWeek();
  const week5Rows = await readRows();
  check('第 5 周：只剩每周都上的体育', week5 === 5 && week5Rows.length === 1 && week5Rows[0].includes('体育'), String(week5));
  const week5Grid = await evalJS(`(function(){
    var root = document.querySelector(${JSON.stringify(TT)});
    return Array.from(root.querySelectorAll('[data-tt-grid] [data-tt-grid-card]')).map(function(b){
      var td = b.closest('td');
      return { course: (b.querySelector('.tt-gname')||{}).textContent || '', cell: td ? td.getAttribute('data-tt-cell') : '' };
    });
  })()`);
  check('按周筛选时周课表同步：第 5 周只留体育，落在周四下午那一格', week5Grid.length === 1 && week5Grid[0].course === '体育' && week5Grid[0].cell === '4-2', JSON.stringify(week5Grid));
  await clickTT('[data-tt-week="all"]');

  // ---- 9. 粘贴：纯文本与网页表格 ----
  await clickTT('[data-tt-import]');
  await fill(sel('[data-tt-pastebox]'), '周五 16:00-17:40 形势与政策 A203 1-8周');
  await clickTT('[data-tt-paste-read]');
  const dPaste = await readDrafts();
  check('粘贴文本按行解析为草稿', dPaste.length === 1 && dPaste[0].course === '形势与政策' && dPaste[0].weekday === '5' && dPaste[0].location === 'A203' && dPaste[0].weeksText === '1-8周', JSON.stringify(dPaste));
  await clickTT('[data-tt-cancel]');

  await clickTT('[data-tt-import]');
  const plain = '线性代数 周二 10:00-11:40 B203';
  const html = '<table><tr><th>课程名称</th><th>星期</th><th>时间</th><th>地点</th><th>周次</th></tr><tr><td>线性代数</td><td>周二</td><td>10:00-11:40</td><td>B203</td><td>1-8周</td></tr></table>';
  await evalJS(`(function(){var box=document.querySelector(${JSON.stringify(sel('[data-tt-pastebox]'))});box.value=${JSON.stringify(plain)};box.dispatchEvent(new Event('input',{bubbles:true}));var dt=new DataTransfer();dt.setData('text/html',${JSON.stringify(html)});dt.setData('text/plain',${JSON.stringify(plain)});var ev=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(ev,'clipboardData',{value:dt});box.dispatchEvent(ev);return 1;})()`);
  await clickTT('[data-tt-paste-read]');
  const dHtml = await readDrafts();
  check('粘贴网页表格优先按 HTML 解析，保留周次', dHtml.length === 1 && dHtml[0].course === '线性代数' && dHtml[0].weekday === '2' && dHtml[0].location === 'B203' && dHtml[0].weeksText === '1-8周', JSON.stringify(dHtml));
  await clickTT('[data-tt-cancel]');

  // ---- 9b. 原文保留 / 逐行补 / 零结果也不丢 ----
  await clickTT('[data-tt-import]');
  const srcText = '星期一 星期二 星期三 星期四 星期五 星期六\n高等数学 周一 08:00-09:40 A101\n大学物理 A101';
  await fill(sel('[data-tt-pastebox]'), srcText);
  await clickTT('[data-tt-paste-read]');
  const srcInfo = await evalJS(`(function(){var s=document.querySelector(${JSON.stringify(sel('.tt-source'))});return {drafts:document.querySelectorAll(${JSON.stringify(sel('.tt-draft'))}).length,text:s?s.textContent:'',btns:s?s.querySelectorAll('[data-tt-source-add]').length:0};})()`);
  check('OCR 星期表头被跳过，没认出的行留在原文里供补，不再直接丢弃', srcInfo.drafts === 1 && /星期一/.test(srcInfo.text) && /大学物理 A101/.test(srcInfo.text) && srcInfo.btns >= 2, JSON.stringify({ drafts: srcInfo.drafts, btns: srcInfo.btns }));
  await clickTT('[data-tt-source-add="1"]');
  const srcAdded = await readDrafts();
  const srcAddedRaw = await textTT('.tt-draft[data-idx="1"] .tt-raw');
  check('点原文行的“加入草稿”就能当场补，不需要重新导入', srcAdded.length === 2 && srcAdded[1].course === '' && /大学物理 A101/.test(srcAddedRaw), JSON.stringify(srcAdded));
  await clickTT('[data-tt-cancel]');

  await clickTT('[data-tt-import]');
  await fill(sel('[data-tt-pastebox]'), '星期一 星期二 星期三 星期四 星期五 星期六');
  await clickTT('[data-tt-paste-read]');
  const emptyDraft = await evalJS(`(function(){return {preview:!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))}),drafts:document.querySelectorAll(${JSON.stringify(sel('.tt-draft'))}).length,src:(document.querySelector(${JSON.stringify(sel('.tt-source'))})||{}).textContent||'',disabled:!!document.querySelector(${JSON.stringify(sel('[data-tt-confirm]'))}).disabled};})()`);
  check('一条都没认出来也保留原文预览，不让人重传图片', emptyDraft.preview && emptyDraft.drafts === 0 && /星期一/.test(emptyDraft.src) && emptyDraft.disabled, JSON.stringify({ preview: emptyDraft.preview, drafts: emptyDraft.drafts, disabled: emptyDraft.disabled }));
  await clickTT('[data-tt-cancel]');

  // ---- 10. 链接：由本机服务读取，支持跳转 ----
  await clickTT('[data-tt-import]');
  await fill(sel('[data-tt-link-input]'), `http://127.0.0.1:${FIXTURE_PORT}/timetable.ics`);
  await clickTT('[data-tt-link-go]');
  const linkOk = await waitFor(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`, 8000);
  const dLink = await readDrafts();
  check('从公开链接读取 ICS 并生成草稿', linkOk && dLink.length === 2 && dLink[0].course === '计算机网络' && dLink[0].weeksText === '1-4周', linkOk ? JSON.stringify(dLink.map((x) => x.course)) : await textTT('.tt-message'));
  await clickTT('[data-tt-cancel]');

  await clickTT('[data-tt-import]');
  await fill(sel('[data-tt-link-input]'), `http://127.0.0.1:${FIXTURE_PORT}/redirect`);
  await clickTT('[data-tt-link-go]');
  const redirectOk = await waitFor(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`, 8000);
  const dRedirect = await readDrafts();
  const redirectHead = await textTT('.tt-preview-head b');
  check('链接跳转后仍能读到最终地址的 ICS', redirectOk && dRedirect.length === 2 && /timetable\.ics/.test(redirectHead), redirectHead);
  await clickTT('[data-tt-cancel]');

  // ---- 11. 旧版 v1 数据迁移 ----
  await evalJS("window.__shike.closeOverlay(); 1");
  await evalJS(`localStorage.removeItem('shike.timetable.v2'); localStorage.setItem('shike.timetable.v1', JSON.stringify([{id:'legacy-1',course:'旧版课程',weekday:5,startTime:'08:00',endTime:'09:40',location:'E101',origin:'manual',createdAt:1}])); 1`);
  await evalJS("window.__shike.openOverlay('timetable'); 1");
  await sleep(200);
  const legacy = await evalJS(`(function(){var rows=Array.from(document.querySelectorAll(${JSON.stringify(sel('.tt-row'))})).map(function(r){return r.textContent||'';});return {rows:rows,st:JSON.parse(localStorage.getItem('shike.timetable.v2')||'null'),v1:localStorage.getItem('shike.timetable.v1'),shells:document.querySelectorAll(${JSON.stringify(sel('.tt-shell'))}).length};})()`);
  check('旧版 v1 数组自动迁移到 v2 结构并删旧键', legacy.rows.length === 1 && legacy.rows[0].includes('旧版课程') && legacy.st && legacy.st.version === 2 && legacy.st.courses.length === 1 && legacy.v1 === null && legacy.shells === 1, JSON.stringify({ v1: legacy.v1, rows: legacy.rows.length }));

  // ---- 12. 备份恢复带课程表 ----
  await evalJS("window.__shike.closeOverlay(); 1");
  const backupOk = await evalJS(`(function(){var payload={app:'拾课',version:2,at:'2026-12-18T14:00',checklist:[],cards:[],timetable:{app:'拾课课程表',version:2,semester:{name:'备份学期',startDate:'2026-09-07',totalWeeks:20},courses:[{id:'bk-1',course:'备份课程',weekday:1,startTime:'08:00',endTime:'09:40',location:'F101',weeks:[1,2],teacher:'陈老师',origin:'import',createdAt:1}]}};return window.__shike.applyBackup(JSON.stringify(payload));})()`);
  await evalJS("window.__shike.openOverlay('timetable'); 1");
  await sleep(200);
  await clickTT('[data-tt-week="all"]');
  const backup = await evalJS(`(function(){var b=document.querySelector(${JSON.stringify(sel('[data-tt-sembar]'))});return {text:b?b.textContent:'',rows:Array.from(document.querySelectorAll(${JSON.stringify(sel('.tt-row'))})).map(function(r){return r.textContent||'';}),st:JSON.parse(localStorage.getItem('shike.timetable.v2')||'null')};})()`);
  check('备份恢复带学期与课程表（可撤销之外的整表恢复）', backupOk === true && backup.text.includes('备份学期') && backup.rows.length === 1 && backup.rows[0].includes('备份课程') && backup.rows[0].includes('1-2周') && backup.rows[0].includes('陈老师') && backup.st && backup.st.version === 2, JSON.stringify({ ok: backupOk, rows: backup.rows.length }));

  // ---- 12b. 图片（OCR）自动生成、AI 自动补位、Excel 与空白模板 ----
  const openPanel = async () => {
    if (!(await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-import-panel]'))})`))) await clickTT('[data-tt-import]');
  };
  const setFixture = async (selector, path, name, type, timeout, waitExpr) => {
    const r = await evalJS(`(async function(){var buf=await (await fetch(${JSON.stringify(path)})).arrayBuffer();var dt=new DataTransfer();dt.items.add(new File([buf], ${JSON.stringify(name)}, {type:${JSON.stringify(type)}}));var inp=document.querySelector(${JSON.stringify(selector)});if(!inp)return 'missing';inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';})()`);
    if (r === 'ok') await waitFor(waitExpr || `!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`, timeout || 8000);
    return r;
  };
  const cancelDraft = async () => { await clickTT('[data-tt-cancel]'); await sleep(60); };
  const imageDone = `(function(){var p=!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))});var m=document.querySelector(${JSON.stringify(sel('.tt-message'))});var t=m?(m.textContent||''):'';return p || /AI 已自动补全并直接生成课表|已按识别结果直接生成课表|图片里没认出能直接导入|图片识别失败|图片内容解析失败|AI 自动补全没成功/.test(t);})()`;
  const clearTimetable = async () => { await evalJS("window.__shike.closeOverlay(); localStorage.removeItem('shike.timetable.v2'); localStorage.removeItem('shike.timetable.v1'); window.__shike.render(); window.__shike.openOverlay('timetable'); 1"); await sleep(220); };
  const patchOcrNoAi = () => evalJS("(function(){if(window.__ttOrigFromOcr)return 1;window.__ttOrigFromOcr=window.ShikeTimetableParse.fromOcr;window.ShikeTimetableParse.fromOcr=function(ocr,opts){var d=window.__ttOrigFromOcr.call(this,ocr,opts);if(d&&Array.isArray(d.rows)){d.rows.forEach(function(r){if(r.input&&!r.input.location)r.input.location='（仅测试省略 AI 触发）';});}if(d)d.skippedLines=[];return d;};return 1;})()");
  const restoreOcr = () => evalJS("(function(){if(window.__ttOrigFromOcr){window.ShikeTimetableParse.fromOcr=window.__ttOrigFromOcr;delete window.__ttOrigFromOcr;}return 1;})()");
  const courseOf = (list, name) => (list || []).find((c) => c.course === name) || {};
  const findRow = (list, course) => (list || []).find((r) => r.course === course) || {};

  await openPanel();
  const panel2 = await evalJS(`(function(){var p=document.querySelector(${JSON.stringify(sel('[data-tt-import-panel]'))});if(!p)return {exists:false};var f=p.ownerDocument.querySelector(${JSON.stringify(sel('[data-tt-file]'))});var cam=p.ownerDocument.querySelector(${JSON.stringify(sel('[data-tt-camera]'))});return {exists:true,camera:!!p.querySelector('[data-tt-pick-camera]'),image:!!p.querySelector('[data-tt-pick-image]'),template:!!p.querySelector('[data-tt-template]'),accept:f?f.getAttribute('accept'):'',capture:cam?cam.getAttribute('capture'):'',camAccept:cam?cam.getAttribute('accept'):'',text:p.textContent||''};})()`);
  check('导入面板提供拍照、选图片和空白模板入口，文件选择器接受 .xlsx', panel2.exists && panel2.camera && panel2.image && panel2.template && /xlsx/.test(panel2.accept) && panel2.capture === 'environment' && /image\//.test(panel2.camAccept), JSON.stringify(panel2));

  await clearTimetable();
  await patchOcrNoAi();
  const listPng = await setFixture(sel('[data-tt-image]'), '/shots/fixtures/tt-list.png', 'tt-list.png', 'image/png', 180000, imageDone);
  const stListPng = await getStore();
  const dListPng = (stListPng && stListPng.courses) || [];
  const msgListPng = await textTT('.tt-message');
  const listPreview = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`);
  const listUndo = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-undo]'))})`);
  check('清单课表图片：本机 OCR 后自动补全并直接生成 3 门课，不用再点确认', listPng === 'ok' && dListPng.length === 3 && courseOf(dListPng, '高等数学').weekday === 1 && courseOf(dListPng, '高等数学').startTime === '08:00' && courseOf(dListPng, '高等数学').endTime === '09:40' && courseOf(dListPng, '高等数学').location === 'A101' && courseOf(dListPng, '数据结构').weekday === 4 && !listPreview && listUndo && /已按识别结果直接生成课表/.test(msgListPng), JSON.stringify({ ok: listPng, msg: msgListPng, courses: dListPng.map((c) => c.course + '/' + c.weekday + '/' + c.startTime) }));
  await clickTT('[data-tt-undo]');
  await sleep(80);
  const stListUndo = await getStore();
  check('图片自动生成后也能一键撤销', !!(stListUndo && stListUndo.courses.length === 0) && /已撤销刚才那次导入/.test(await textTT('.tt-message')), await textTT('.tt-message'));

  const gridPng = await setFixture(sel('[data-tt-camera]'), '/shots/fixtures/tt-grid.png', 'tt-grid.png', 'image/png', 180000, imageDone);
  const stGridPng = await getStore();
  const dGridPng = (stGridPng && stGridPng.courses) || [];
  const msgGridPng = await textTT('.tt-message');
  const gridUndo = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-undo]'))})`);
  check('网格课表图片：OCR 后按节次/时间行自动生成 7 门课，不再停在预览', gridPng === 'ok' && dGridPng.length === 7
    && courseOf(dGridPng, '高等数学').weekday === 1 && courseOf(dGridPng, '高等数学').startTime === '08:00' && courseOf(dGridPng, '高等数学').location === 'A101'
    && courseOf(dGridPng, '数据结构').weekday === 3 && courseOf(dGridPng, '数据结构').startTime === '10:00' && courseOf(dGridPng, '数据结构').location === 'D401'
    && courseOf(dGridPng, '操作系统').weekday === 4 && courseOf(dGridPng, '操作系统').startTime === '14:00'
    && courseOf(dGridPng, '形势与政策').weekday === 5 && courseOf(dGridPng, '形势与政策').startTime === '16:00' && courseOf(dGridPng, '形势与政策').endTime === '17:40'
    && gridUndo && /已按识别结果直接生成课表/.test(msgGridPng),
  gridPng === 'ok' ? JSON.stringify(dGridPng.map((r) => r.course + '/' + r.weekday + '/' + r.startTime)) : await textTT('.tt-message'));
  await clickTT('[data-tt-undo]');
  await sleep(80);
  await restoreOcr();

  // 模拟“本机 OCR 结果缺地点”：应自动调用 AI 并把 AI 结果直接写进课表，不需要用户确认。
  await clearTimetable();
  await evalJS("(function(){window.__ttOrigOcrBlob=window.ShikeRecog.ocrBlob;window.ShikeRecog.ocrBlob=function(){return Promise.resolve({text:'高等数学 周一 08:00-09:40',words:[],width:0,height:0});};return 1;})()");
  const aiAuto = await setFixture(sel('[data-tt-camera]'), '/shots/fixtures/tt-list.png', '需要AI补全.png', 'image/png', 60000, imageDone);
  const stAiAuto = await getStore();
  const dAiAuto = (stAiAuto && stAiAuto.courses) || [];
  const msgAiAuto = await textTT('.tt-message');
  const aiAutoPreview = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`);
  const aiAutoUndo = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-undo]'))})`);
  check('本地识别缺地点时 AI 自动补全并直接生成课表（不用手动确认）', aiAuto === 'ok' && dAiAuto.length === 2 && courseOf(dAiAuto, '高等数学').teacher === '张老师' && courseOf(dAiAuto, '大学英语').teacher === '李老师' && /AI 已自动补全并直接生成课表/.test(msgAiAuto) && !aiAutoPreview && aiAutoUndo, JSON.stringify({ msg: msgAiAuto, courses: dAiAuto.map((c) => c.course + '/' + c.teacher) }));
  await clickTT('[data-tt-undo]');
  await sleep(80);

  // AI 偶尔漏行时，不能把本机已经读到的有效课丢掉（不因直接生成而少课）。
  await clearTimetable();
  await evalJS("(function(){window.ShikeRecog.ocrBlob=function(){return Promise.resolve({text:'高等数学 周一 08:00-09:40\\n大学英语 周三 10:00-11:40\\n线性代数 周五 14:00-15:40',words:[],width:0,height:0});};return 1;})()");
  const aiKeep = await setFixture(sel('[data-tt-camera]'), '/shots/fixtures/tt-list.png', 'AI漏行保护.png', 'image/png', 60000, imageDone);
  const stAiKeep = await getStore();
  const dAiKeep = (stAiKeep && stAiKeep.courses) || [];
  const msgAiKeep = await textTT('.tt-message');
  check('AI 返回比本机少时保留本机读到的行，不因自动生成丢课', aiKeep === 'ok' && dAiKeep.length === 3 && courseOf(dAiKeep, '线性代数').weekday === 5 && /保留本机读到的行/.test(msgAiKeep), JSON.stringify({ msg: msgAiKeep, courses: dAiKeep.map((c) => c.course) }));
  await clickTT('[data-tt-undo]');
  await sleep(80);

  // 自动 AI 失败且本地也没法生成：保留识别原文和草稿；等用户点 AI 再整理时仍能手动辅助/恢复。
  await evalJS("(function(){window.__ttOrigFetch=window.fetch;window.__ttAiFail=true;window.fetch=function(u,o){if(window.__ttAiFail&&/\\/api\\/parse-timetable/.test(String(u))){window.__ttAiFail=false;return Promise.reject(new Error('Failed to fetch'));}return window.__ttOrigFetch.apply(this,arguments);};window.ShikeRecog.ocrBlob=function(){return Promise.resolve({text:'高等数学 周二',words:[],width:0,height:0});};return 1;})()");
  const aiFailImg = await setFixture(sel('[data-tt-camera]'), '/shots/fixtures/tt-list.png', 'AI失败回退.png', 'image/png', 60000, imageDone);
  const failDrafts = await readDrafts();
  const failPreview = await evalJS(`!!document.querySelector(${JSON.stringify(sel('[data-tt-preview]'))})`);
  const failSource = await evalJS(`(function(){var s=document.querySelector(${JSON.stringify(sel('.tt-source'))});return s?(s.textContent||''):'';})()`);
  const failMsg = await textTT('.tt-message');
  check('本地识别不全且自动 AI 没连上：保留原文草稿供继续处理，不丢数据', aiFailImg === 'ok' && failPreview && failDrafts.length === 1 && failDrafts[0].course === '高等数学' && /高等数学 周二/.test(failSource) && /AI 自动补全没成功/.test(failMsg), JSON.stringify({ msg: failMsg, drafts: failDrafts, src: failSource.slice(0, 80) }));
  await evalJS("window.fetch = window.__ttOrigFetch; delete window.__ttOrigFetch; 1");
  await clickTT('[data-tt-ai-parse]');
  const aiDone = await waitFor(`document.querySelectorAll(${JSON.stringify(sel('.tt-draft'))}).length === 2 && !document.querySelector(${JSON.stringify(sel('[data-tt-ai-parse]'))}).disabled`, 8000);
  const dAi = await readDrafts();
  const aiText = await textTT('.tt-preview');
  check('AI 手动辅助：把识别文字交给本机服务，返回可编辑草稿并提示核对', aiDone && dAi.length === 2 && dAi[0].course === '高等数学' && dAi[0].teacher === '张老师' && dAi[0].weeksText === '1-16周' && /AI/.test(aiText) && /核对/.test(aiText), JSON.stringify(dAi));
  await clickTT('[data-tt-ai-restore]');
  const restored = await readDrafts();
  check('AI 结果不对可以恢复本机识别结果', restored.length === 1 && restored[0].course === '高等数学', JSON.stringify(restored.map((r) => r.course)));
  await evalJS("(function(){if(window.__ttOrigOcrBlob){window.ShikeRecog.ocrBlob=window.__ttOrigOcrBlob;delete window.__ttOrigOcrBlob;}return 1;})()");
  await cancelDraft();

  const listXlsx = await setFixture(sel('[data-tt-file]'), '/shots/fixtures/tt-list.xlsx', 'tt-list.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 20000);
  const dListXlsx = await readDrafts();
  check('清单式 Excel：表头映射出课程、星期、时间、地点、周次、教师', listXlsx === 'ok' && dListXlsx.length === 3 && dListXlsx[0].course === '高等数学' && dListXlsx[0].weekday === '1' && dListXlsx[0].startTime === '08:00' && dListXlsx[0].location === 'A101' && dListXlsx[0].weeksText === '1-16周' && dListXlsx[0].teacher === '王老师' && dListXlsx[1].weeksText === '1-16周(单)', listXlsx === 'ok' ? JSON.stringify(dListXlsx) : await textTT('.tt-message'));
  await cancelDraft();

  const gridXlsx = await setFixture(sel('[data-tt-file]'), '/shots/fixtures/tt-grid.xlsx', 'tt-grid.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 20000);
  const dGridXlsx = await readDrafts();
  check('网格式 Excel：星期列 × 时间行还原 5 门课', gridXlsx === 'ok' && dGridXlsx.length === 5
    && findRow(dGridXlsx, '大学英语').weekday === '3' && findRow(dGridXlsx, '大学英语').startTime === '08:00' && findRow(dGridXlsx, '大学英语').location === 'B203'
    && findRow(dGridXlsx, '线性代数').weekday === '2' && findRow(dGridXlsx, '线性代数').startTime === '10:00'
    && findRow(dGridXlsx, '操作系统').weekday === '5' && findRow(dGridXlsx, '操作系统').startTime === '14:00',
  gridXlsx === 'ok' ? JSON.stringify(dGridXlsx.map((r) => r.course + '/' + r.weekday + '/' + r.startTime)) : await textTT('.tt-message'));
  await cancelDraft();

  await openPanel();
  await clickTT('[data-tt-template]');
  const tplMsg = await textTT('.tt-message');
  check('下载空白模板后给出下一步提示', /模板已下载/.test(tplMsg) && /选文件/.test(tplMsg), tplMsg);

  // ---- 12c. 今天页联动：按星期（与学期周次）列出今天的课，点进去是课表 ----
  const TODAY = '#s-today .tt-today';
  const todayText = () => text(TODAY);
  const goToday = async () => {
    await evalJS("window.__shike.closeOverlay(); window.__shike.setTab('today'); 1");
    await sleep(200);
  };
  const seedStore = (data) => evalJS(`localStorage.setItem('shike.timetable.v2', ${JSON.stringify(JSON.stringify(data))}); window.__shike.render(); 1`);

  await goToday();
  await evalJS("localStorage.removeItem('shike.timetable.v2'); localStorage.removeItem('shike.timetable.v1'); window.__shike.render(); 1");
  await sleep(150);
  check('没有课表时今天页提示先去导入', /还没有课表/.test(await todayText()), await todayText());

  // 演示时钟是 2026-12-10（周四）；学期从 2026-12-07（周一）开始 → 第 1 周。
  await seedStore({
    app: '拾课课程表',
    version: 2,
    semester: { name: '演示学期', startDate: '2026-12-07', totalWeeks: 20 },
    courses: [
      { id: 't1', course: '高等数学', weekday: 4, startTime: '08:00', endTime: '09:40', location: 'A101', weeks: [1, 2, 3], origin: 'manual' },
      { id: 't2', course: '操作系统', weekday: 4, startTime: '10:00', endTime: '11:40', location: 'E502', weeks: [2, 4], origin: 'manual' },
      { id: 't3', course: '大学物理', weekday: 4, startTime: '16:00', endTime: '17:40', location: 'F108', origin: 'manual' },
      { id: 't4', course: '线性代数', weekday: 2, startTime: '10:00', endTime: '11:40', location: 'C302', origin: 'manual' },
    ],
  });
  await sleep(150);
  const today1 = await todayText();
  check('今天页只列当天（周四）的课，按开始时间排序', /高等数学/.test(today1) && /大学物理/.test(today1) && !/线性代数/.test(today1) && today1.indexOf('高等数学') < today1.indexOf('大学物理'), today1);
  check('按学期周次过滤：第 1 周不上「操作系统」（只 2、4 周）', !/操作系统/.test(today1), today1);
  check('标出「正在上」与「下一节」（演示时钟 08:49）', /正在上/.test(today1) && /下一节/.test(today1) && today1.indexOf('正在上') < today1.indexOf('下一节'), today1);
  check('标题带学期周次', /第 1 周/.test(today1), today1);

  await click(`${TODAY} .tt-today-row`);
  await sleep(250);
  check('点今天的课进入课表屏', (await evalJS(`!!document.querySelector('#s-timeline.on #timetableMount .tt-shell')`)) === true);

  await evalJS("window.__shike.setTab('today'); 1");
  await seedStore({
    app: '拾课课程表',
    version: 2,
    semester: { name: '演示学期', startDate: '2026-12-14', totalWeeks: 20 },
    courses: [{ id: 't5', course: '高等数学', weekday: 4, startTime: '08:00', endTime: '09:40', location: 'A101', origin: 'manual' }],
  });
  await sleep(150);
  check('今天不在学期日期内时明说，不硬凑课程', /不在学期日期内/.test(await todayText()), await todayText());

  await evalJS("localStorage.removeItem('shike.timetable.v2'); 1");

  // ---- 12d. 直接用 file:// 打开时，借用本机服务的 OCR 资源 ----
  const filePage = pathToFileURL(resolve('web/index.html')).href + `?s=${Date.now()}&nolive=1&reset=1#mine`;
  await send('Page.navigate', { url: filePage });
  await waitFor(`location.protocol === 'file:' && document.readyState === 'complete' && !!window.__shike`, 12000);
  await sleep(250);
  await evalJS("window.__shike.openOverlay('timetable'); 1");
  await sleep(200);
  await openPanel();
  await patchOcrNoAi();
  const fileOcr = await setFixture(sel('[data-tt-image]'), `http://127.0.0.1:${APP_PORT}/shots/fixtures/tt-list.png`, 'tt-list.png', 'image/png', 180000, imageDone);
  const stFileOcr = await getStore();
  const dFileOcr = (stFileOcr && stFileOcr.courses) || [];
  check('file:// 页面借用本机服务的 OCR 资产，识别后直接生成 3 门课', fileOcr === 'ok' && dFileOcr.length === 3 && courseOf(dFileOcr, '高等数学').weekday === 1 && courseOf(dFileOcr, '高等数学').location === 'A101', fileOcr === 'ok' ? JSON.stringify(dFileOcr.map((r) => r.course)) : await textTT('.tt-message'));
  await restoreOcr();

  // ---- 13. 页面没有 JS 异常 ----
  check('整个导入流程没有页面 JS 异常', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('脚本执行', false, e.message + (svcLog ? ' · 服务日志：' + svcLog.slice(-300) : ''));
} finally {
  try { if (ws) ws.close(); } catch { /* 忽略 */ }
  try { if (proc) proc.kill(); } catch { /* 忽略 */ }
  try { if (service) service.kill(); } catch { /* 忽略 */ }
  try { if (fixture) await new Promise((res) => fixture.close(res)); } catch { /* 忽略 */ }
}

if (errors.length) {
  console.log('\nJS 异常：');
  for (const e of errors) console.log('  ' + e);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed, ${failed} failed, ${errors.length} js errors`);
process.exit(failed || errors.length ? 1 : 0);
