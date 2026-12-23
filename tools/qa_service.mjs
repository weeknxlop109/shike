// 拾课 · 问答服务（同一端口既发页面，也答「这一讲」里的问题）
//
//   node tools/qa_service.mjs           默认固定 127.0.0.1:8791，同时把 web/ 当静态站点
//   打开 http://127.0.0.1:8791/         前端调 /api/ask，凭据只留在这一侧
//   8787 留给别的项目，拾课不占用、不探测、不自动回退。
//
// 上游凭据的来源（三选一，都不进代码库）：
//   1) 环境变量 SHIKE_QA_KEY
//   2) 启动参数 --key=***
//   3) 文件 .secrets/credential（已在 .gitignore）
// 若 HOST 不是回环地址，还必须设置 SHIKE_QA_ACCESS_TOKEN；浏览器来源用 SHIKE_QA_ORIGINS 白名单。
//
// 其它可选环境变量：SHIKE_QA_BASE、SHIKE_QA_ENGINE、SHIKE_PORT（仅测试隔离）、SHIKE_QA_TIMEOUT、SHIKE_QA_MOCK=1
// 课程表图片导入：POST /api/parse-timetable，只把识别出的文字交给模型整理成课程行；
// 不发送原图，也不自动保存，结果仍要用户逐行核对。
// 课程表链接导入：POST /api/fetch-timetable，只读公开 http/https 页面；自检可用
// SHIKE_FETCH_ALLOW_PRIVATE=1 临时放开内网（不要在正式环境打开）。
// 调试用：SHIKE_QA_MOCK=1 时不打上游，返回构造好的答案（含一次「引文造假」用例，
// 问句里带「注入」两字触发），供 web_check_ask.mjs 做确定性断言。
//
// 设计说明见 docs/qa-design.md：材料挑选 → 组织答案 → 逐字核出处 → 本地降级（页面明示）。

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchPublicText } from './net_guard.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const WEB = path.join(ROOT, 'web');

const PORT = Number(process.env.SHIKE_PORT || 8791); // 不读取通用的 PORT，避免被别的项目环境带到 8787
const HOST = process.env.HOST || '127.0.0.1';
const MOCK = process.env.SHIKE_QA_MOCK === '1';
const BASE = (process.env.SHIKE_QA_BASE || 'https://desktop-p7h5ufc.tail1d371c.ts.net/v1').replace(/\/+$/, '');
const ENGINE = process.env.SHIKE_QA_ENGINE || 'Qwen4-35B-A3B';
const TIMEOUT_MS = Number(process.env.SHIKE_QA_TIMEOUT || 15000);
const MAX_Q = 300;
const MAX_DOCS = 8;
const MAX_DOC_TEXT = 420;
const MAX_TT_TEXT = 20000;
const MAX_TT_ROWS = 80;
const ACCESS_TOKEN = String(process.env.SHIKE_QA_ACCESS_TOKEN || '').trim();
const ALLOWED_ORIGINS = new Set(
  String(process.env.SHIKE_QA_ORIGINS || `http://127.0.0.1:${PORT},http://localhost:${PORT},null`)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean),
);
const IS_LOOPBACK = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(HOST);
if (!IS_LOOPBACK && !ACCESS_TOKEN) {
  throw new Error('非本机监听必须设置 SHIKE_QA_ACCESS_TOKEN；默认只允许回环地址。');
}

/** 从任何字符串里抹掉可能的凭据片段（上游报错回显时兜底） */
function redact(s, cred) {
  if (!s) return '';
  let out = String(s);
  if (cred) out = out.split(cred).join('[redacted]');
  return out.replace(/sk-[A-Za-z0-9_\-]{6,}/g, '[redacted]');
}

function loadCredential() {
  if (process.env.SHIKE_QA_KEY) return process.env.SHIKE_QA_KEY.trim();
  const arg = process.argv.find((a) => a.startsWith('--key='));
  if (arg) return arg.slice(6).trim();
  const f = path.join(ROOT, '.secrets', 'credential');
  try {
    return fs.readFileSync(f, 'utf8').trim();
  } catch {
    return '';
  }
}
const CRED = MOCK ? 'fixture-credential' : loadCredential();

/* ── 静态站点 ─────────────────────────────────────────────── */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '') p = '/index.html';
  const abs = path.join(WEB, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!abs.startsWith(WEB)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.readFile(abs, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found: ' + p);
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
      // 静态资源只有页面本身；放开 CORS 让 file:// 打开的页面也能借用本机 OCR/ASR 模型。
      // 问答接口仍走 /api/ 的 origin 校验，不在这里放开。
      'access-control-allow-origin': '*',
    });
    res.end(buf);
  });
}

/* ── 问这一讲：只在这一讲的材料里作答 ───────────────────── */

const SYSTEM = [
  '你是「拾课」里的追问助手。学生刚上完这门课，可用的材料只有他这一讲的笔记。',
  '规则，逐条遵守：',
  '1. 只依据 CONTEXT 里的材料回答。材料没写到的，不要补常识、不要推理延伸，更不要编造。',
  '2. 材料的每一条都有 id（形如 seg:2、card:1、q:3、todo:1）。',
  '3. 回答里只要用到材料，就必须给出出处：citations 每项含 id 与 quote，quote 必须是该条材料里**逐字连续**的一段原文（6–60 字），不得改写、不得拼接两处。',
  '4. 材料不足以回答时，insufficient 置 true，answer 用一句话说明「这一讲的材料里没有」，不要猜。',
  '5. 输出严格 JSON，不要 markdown 代码块，不要多余解释：',
  '{"answer":"…","citations":[{"id":"seg:2","quote":"…"}],"insufficient":false}',
  '6. 语气克制，像助教，不用「您」，不用感叹号。',
].join('\n');

function norm(s) {
  return String(s)
    .replace(/\s+/g, '')
    .replace(/[，。、；：！？,.;:!?"'「」『』（）()《》【】\-—–~…]/g, '');
}

/** 服务端也核一遍出处（前端还会再核一次，双保险） */
function auditCitations(parsed, docs) {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const kept = [];
  const dropped = [];
  (Array.isArray(parsed.citations) ? parsed.citations : []).forEach((c) => {
    const d = byId.get(String(c && c.id));
    const quote = String((c && c.quote) || '').trim();
    const normalizedQuote = norm(quote);
    if (!d || normalizedQuote.length < 6) {
      dropped.push({ id: String((c && c.id) || '?'), reason: d ? '引文太短（至少 6 个字）' : '没有这条材料' });
      return;
    }
    if (normalizedQuote.length > 60) {
      dropped.push({ id: d.id, reason: '引文太长（最多 60 个字）' });
      return;
    }
    if (norm(d.text).indexOf(normalizedQuote) >= 0) {
      kept.push({ id: d.id, kind: d.kind, meta: d.meta, go: d.go, quote: quote.slice(0, 80) });
    } else {
      dropped.push({ id: d.id, reason: '引文在该材料里找不到' });
    }
  });
  return { kept, dropped };
}

/** mock：不打上游，给出两种确定形态（正常 / 夹带一条编造引文） */
function fixtureAnswer(body) {
  const docs = body.docs || [];
  const bad = /注入|fabricat|fake/i.test(body.question || '');
  const d0 = docs[0] || { id: 'seg:0', kind: '转写', meta: '', go: 'timeline', text: '' };
  const d1 = docs[1] || d0;
  const cites = [{ id: d0.id, quote: d0.text.slice(0, 18) }];
  if (bad) cites.push({ id: d1.id, quote: '这段引文在材料里根本不存在' });
  else if (docs[1]) cites.push({ id: d1.id, quote: d1.text.slice(0, 16) });
  return {
    answer: bad
      ? '按材料看，这里讲的是定义与条件；另外一条引文我核不上。'
      : '按这一讲的材料：' + String(d0.text).slice(0, 30) + '…，另外一处材料与此相关。',
    citations: cites,
    insufficient: false,
  };
}

async function composeAnswer(body) {
  const docs = body.docs;
  const ctx = docs
    .map((d) => `[${d.id}] (${d.kind} ${d.meta || ''})\n${String(d.text).slice(0, MAX_DOC_TEXT)}`)
    .join('\n\n');
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `CONTEXT:\n${ctx}\n\n学生问：${body.question}` },
  ];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + CRED },
      body: JSON.stringify({
        model: ENGINE,
        messages,
        temperature: 0.2,
        max_tokens: 500,
        response_format: { type: 'json_object' },
        stream: false,
      }),
      signal: ctl.signal,
    });
    const text = await r.text();
    if (!r.ok) throw new Error('upstream ' + r.status + ': ' + redact(text, CRED).slice(0, 200));
    const j = JSON.parse(text);
    const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!content) throw new Error('upstream 返回里没有 content');
    const raw = String(content).replace(/^```(?:json)?/i, '').replace(/```$/,'').trim();
    return JSON.parse(raw);
  } finally {
    clearTimeout(timer);
  }
}

const TIMETABLE_SYSTEM = [
  '你是「拾课」的课程表整理助手。输入是课表图片或网页 OCR 后的纯文本（没有原图），可能顺序混乱、列错位、有表头、有重复，一格里有不止一门课。',
  '任务：只从这段文字里整理课程，输出 rows。必须忠于原文，不要补常识，不要编造没出现的课程、地点、教师或周次；但可以根据下面的默认作息把「节次」换成钟点。',
  '每条字段固定为：course（课程名，必填）、weekday（1=周一 … 7=周日）、startTime、endTime（HH:mm）、location（读不出就空字符串）、weeks（如 "1-16周" 或 "1,3,5周" 或 "2-16周(双周)"，读不出就空字符串）、teacher（读不出就空字符串）。',
  '默认作息（原文写了钟点就优先用原文；只有节次时用它补全）：第1节 08:00-08:45、2 08:55-09:40、3 10:00-10:45、4 10:55-11:40、5 14:00-14:45、6 14:55-15:40、7 16:00-16:45、8 16:55-17:40、9 19:00-19:45、10 19:55-20:40、11 20:50-21:35、12 21:45-22:30。连上多节时，开始取第一节开始、结束取最后一节结束，例如 [01-02]节 → 08:00-09:40，[03-04]节 → 10:00-11:40。',
  '一格里有多个节次标记或多门课（例如「大学英语 … [01-02]节 初级财务会计学 … [03-04]节」）时，必须拆成多行，每门课各自保留自己的周次、教师和地点；不要漏掉后面的课，也不要把教师名或周次粘进课程名。',
  '课表可能只有星期表头和左侧节次而没有钟点：按默认作息补上 startTime/endTime，并在 notes 里说明用了默认作息。完全对不上任何字段的碎片写进 notes，不要硬凑；一个课程都识别不出时 rows 返回空数组。',
  '输出严格 JSON，不要 markdown 代码块，不要解释：{"rows":[{"course":"高等数学","weekday":1,"startTime":"08:00","endTime":"09:40","location":"A101","weeks":"1-16周","teacher":"张老师"}],"notes":"…"}',
].join('\n');

function fixtureTimetable() {
  return {
    rows: [
      { course: '高等数学', weekday: 1, startTime: '08:00', endTime: '09:40', location: 'A101', weeks: '1-16周', teacher: '张老师' },
      { course: '大学英语', weekday: 3, startTime: '10:00', endTime: '11:40', location: 'B203', weeks: '1-16周', teacher: '李老师' },
    ],
    notes: '这是 mock 结果，用于自检。',
  };
}

async function composeTimetableParse(text) {
  const messages = [
    { role: 'system', content: TIMETABLE_SYSTEM },
    { role: 'user', content: '识别文字：\n' + String(text).slice(0, MAX_TT_TEXT) },
  ];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + CRED },
      body: JSON.stringify({
        model: ENGINE,
        messages,
        temperature: 0,
        max_tokens: 1500,
        response_format: { type: 'json_object' },
        stream: false,
      }),
      signal: ctl.signal,
    });
    const text = await r.text();
    if (!r.ok) throw new Error('upstream ' + r.status + ': ' + redact(text, CRED).slice(0, 200));
    const j = JSON.parse(text);
    const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!content) throw new Error('upstream 返回里没有 content');
    const raw = String(content).replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    return JSON.parse(raw);
  } finally {
    clearTimeout(timer);
  }
}

function cleanTimetableRows(parsed) {
  const src = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.rows) ? parsed.rows : []);
  const pick = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  return src.slice(0, MAX_TT_ROWS)
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      course: pick(r.course, 80),
      weekday: typeof r.weekday === 'number' ? r.weekday : pick(r.weekday, 12),
      startTime: pick(r.startTime, 12),
      endTime: pick(r.endTime, 12),
      location: pick(r.location, 80),
      weeks: pick(r.weeks, 80),
      teacher: pick(r.teacher, 60),
    }))
    .filter((r) => r.course || r.weekday || r.startTime || r.endTime || r.location || r.weeks || r.teacher);
}

/* ── 限流：免得前端一个 bug 把上游打爆 ─────────────────────── */

const buckets = new Map();
function allow(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { t: now, n: 0 };
  if (now - b.t > 60000) {
    b.t = now;
    b.n = 0;
  }
  b.n += 1;
  buckets.set(ip, b);
  return b.n <= 30;
}

function requestOrigin(req) {
  return String(req.headers.origin || '');
}

function originAllowed(req) {
  const origin = requestOrigin(req);
  return !origin || ALLOWED_ORIGINS.has(origin);
}

function tokenMatches(req) {
  if (!ACCESS_TOKEN) return IS_LOOPBACK;
  const provided = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(ACCESS_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function json(req, res, code, obj) {
  const s = JSON.stringify(obj);
  const origin = requestOrigin(req);
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'Origin',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-headers'] = 'content-type, authorization';
    headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
  }
  res.writeHead(code, headers);
  res.end(s);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0;
    const chunks = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > 200_000) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleAsk(req, res) {
  const ip = req.socket.remoteAddress || 'x';
  if (!allow(ip)) {
    json(req, res, 429, { ok: false, code: 'RATE', message: '问得太快了，歇一下再问。' });
    return;
  }
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    json(req, res, 400, { ok: false, code: 'BAD_BODY', message: '请求格式不对。' });
    return;
  }
  const question = String(body.question || '').trim().slice(0, MAX_Q);
  if (question.length < 2) {
    json(req, res, 400, { ok: false, code: 'BAD_QUESTION', message: '先写一句要问的。' });
    return;
  }
  // 只信前端给的结构，并且掐掉超长 / 超量的材料
  const docs = (Array.isArray(body.docs) ? body.docs : [])
    .filter((d) => d && typeof d.id === 'string' && typeof d.text === 'string' && d.text.trim())
    .slice(0, MAX_DOCS)
    .map((d) => ({
      id: String(d.id).slice(0, 40),
      kind: String(d.kind || '材料').slice(0, 12),
      meta: String(d.meta || '').slice(0, 40),
      go: String(d.go || 'timeline').slice(0, 20),
      text: String(d.text).slice(0, MAX_DOC_TEXT),
    }));
  if (!docs.length) {
    json(req, res, 400, { ok: false, code: 'NO_CONTEXT', message: '没有可查的材料。' });
    return;
  }
  if (!MOCK && !CRED) {
    json(req, res, 503, { ok: false, code: 'NO_CRED', message: '服务没配凭据（.secrets/credential 或 SHIKE_QA_KEY）。' });
    return;
  }

  let parsed;
  try {
    if (MOCK) {
      await new Promise((r) => setTimeout(r, 260));
      parsed = fixtureAnswer({ question, docs });
    } else {
      parsed = await composeAnswer({ question, docs });
    }
  } catch (e) {
    const msg = redact(e && e.message, CRED);
    console.warn('[qa] upstream failed:', msg);
    json(req, res, 502, {
      ok: false,
      code: /abort/i.test(msg) ? 'TIMEOUT' : 'UPSTREAM',
      message: '这一讲暂时组织不出答案（' + msg.slice(0, 120) + '）',
    });
    return;
  }

  const { kept, dropped } = auditCitations(parsed, docs);
  json(req, res, 200, {
    ok: true,
    answer: String(parsed.answer || '').slice(0, 600),
    citations: kept,
    dropped: dropped.length,
    droppedReasons: dropped.map((d) => d.reason),
    insufficient: !!parsed.insufficient,
  });
}

/**
 * 课程表链接导入：由本机服务替页面读公开链接，绕开浏览器 CORS。
 * 只支持公开 http/https；私有地址、登录页与二进制文件都会被拒。
 */
async function handleFetchTimetable(req, res) {
  const ip = req.socket.remoteAddress || 'x';
  if (!allow(ip)) {
    json(req, res, 429, { ok: false, code: 'RATE', message: '读取太频繁了，歇一下再试。' });
    return;
  }
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    json(req, res, 400, { ok: false, code: 'BAD_BODY', message: '请求格式不对。' });
    return;
  }
  const url = String(body && body.url || '').trim();
  if (!url) {
    json(req, res, 400, { ok: false, code: 'BAD_URL', message: '先粘贴一个课程表链接。' });
    return;
  }
  try {
    const r = await fetchPublicText(url, {
      allowPrivate: process.env.SHIKE_FETCH_ALLOW_PRIVATE === '1',
      timeoutMs: Number(process.env.SHIKE_FETCH_TIMEOUT || 10000),
      maxBytes: 1024 * 1024,
      maxRedirects: 3,
    });
    json(req, res, 200, { ok: true, url: r.url, contentType: r.contentType, text: r.text, bytes: r.bytes });
  } catch (e) {
    const message = String(e && (e.userMessage || e.message) || '链接读取失败。').slice(0, 300);
    json(req, res, 422, { ok: false, code: String(e && e.code || 'FETCH'), message });
  }
}

/** 仅把 OCR 文字交给模型整理成课程行；原图不经过服务，结果仍需用户核对。 */
async function handleParseTimetable(req, res) {
  const ip = req.socket.remoteAddress || 'x';
  if (!allow(ip)) {
    json(req, res, 429, { ok: false, code: 'RATE', message: 'AI 整理得太快了，歇一下再试。' });
    return;
  }
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    json(req, res, 400, { ok: false, code: 'BAD_BODY', message: '请求格式不对。' });
    return;
  }
  const text = String(body && body.text || '').trim().slice(0, MAX_TT_TEXT);
  if (text.length < 2) {
    json(req, res, 400, { ok: false, code: 'NO_TEXT', message: '先提供识别出的课表文字。' });
    return;
  }
  if (!MOCK && !CRED) {
    json(req, res, 503, { ok: false, code: 'NO_CRED', message: '服务没配凭据（.secrets/credential 或 SHIKE_QA_KEY）。' });
    return;
  }
  let parsed;
  try {
    if (MOCK) {
      await new Promise((r) => setTimeout(r, 120));
      parsed = fixtureTimetable(text);
    } else {
      parsed = await composeTimetableParse(text);
    }
  } catch (e) {
    const msg = redact(e && e.message, CRED);
    console.warn('[timetable-ai] upstream failed:', msg);
    json(req, res, 502, {
      ok: false,
      code: /abort/i.test(msg) ? 'TIMEOUT' : 'UPSTREAM',
      message: 'AI 暂时整理不了这份课表（' + msg.slice(0, 120) + '）',
    });
    return;
  }
  const rows = cleanTimetableRows(parsed);
  const notes = String((parsed && parsed.notes) || '').slice(0, 500);
  json(req, res, 200, { ok: true, rows, notes });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    if (!originAllowed(req)) {
      json(req, res, 403, { ok: false, code: 'ORIGIN', message: '请求来源不在允许列表。' });
      return;
    }
    if (req.method === 'OPTIONS') {
      const origin = requestOrigin(req);
      if (!origin) {
        json(req, res, 403, { ok: false, code: 'ORIGIN', message: '跨域预检必须带允许的来源。' });
        return;
      }
      res.writeHead(204, {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type, authorization',
        'access-control-max-age': '600',
        vary: 'Origin',
      });
      res.end();
      return;
    }
    if (!tokenMatches(req)) {
      json(req, res, 401, { ok: false, code: 'AUTH', message: '访问令牌无效。' });
      return;
    }
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { allow: 'GET,POST,OPTIONS' });
    res.end();
    return;
  }
  if (url.pathname === '/api/health') {
    json(req, res, 200, { ok: true, name: 'shike', ready: MOCK || !!CRED });
    return;
  }
  if (url.pathname === '/api/ask') {
    if (req.method !== 'POST') {
      json(req, res, 405, { ok: false, code: 'METHOD', message: '用 POST。' });
      return;
    }
    handleAsk(req, res).catch((e) => json(req, res, 500, { ok: false, code: 'INTERNAL', message: redact(e && e.message, CRED) }));
    return;
  }
  if (url.pathname === '/api/parse-timetable') {
    if (req.method !== 'POST') {
      json(req, res, 405, { ok: false, code: 'METHOD', message: '用 POST。' });
      return;
    }
    handleParseTimetable(req, res).catch((e) => json(req, res, 500, { ok: false, code: 'INTERNAL', message: redact(e && e.message, CRED) }));
    return;
  }
  if (url.pathname === '/api/fetch-timetable') {
    if (req.method !== 'POST') {
      json(req, res, 405, { ok: false, code: 'METHOD', message: '用 POST。' });
      return;
    }
    handleFetchTimetable(req, res).catch((e) => json(req, res, 500, { ok: false, code: 'INTERNAL', message: redact(e && e.message, CRED) }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    json(req, res, 404, { ok: false, code: 'NOT_FOUND' });
    return;
  }
  serveStatic(req, res);
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('[qa] 端口 ' + PORT + ' 已被别的程序占用（可能是另一个项目的本地服务）。');
    console.error('[qa] 拾课正式端口固定为 8791；正式启动时请先关掉占用 8791 的程序，不要混到别的项目端口。');
  } else {
    console.error('[qa] 启动失败：', e && e.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[qa] 拾课问答服务 ${HOST}:${PORT}`);
  console.log(`[qa] 凭据 ${MOCK ? 'fixture（MOCK 模式）' : CRED ? '已加载' : '未配置'}`);
  console.log(`[qa] 打开 http://${HOST}:${PORT}/ （同一个端口既发页面又答问题）`);
  if (!MOCK && !CRED) console.warn('[qa] 没有凭据：页面会提示 AI 服务没连上，并改用本地材料作答');
});
