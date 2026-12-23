// 拾课 · 问答服务（同一端口既发页面，也答「这一讲」里的问题）
//
//   node tools/qa_service.mjs           默认 127.0.0.1:8787，同时把 web/ 当静态站点
//   打开 http://127.0.0.1:8787/         前端调 /api/ask，凭据只留在这一侧
//
// 凭据的来源（三选一，都不进代码库）：
//   1) 环境变量 SHIKE_QA_KEY
//   2) 文件 .secrets/credential（已在 .gitignore）
//   3) 启动参数 --key=***
//
// 其它可选环境变量：SHIKE_QA_BASE、SHIKE_QA_ENGINE、PORT、SHIKE_QA_TIMEOUT、SHIKE_QA_MOCK=1
// 调试用：SHIKE_QA_MOCK=1 时不打上游，返回构造好的答案（含一次「引文造假」用例，
// 问句里带「注入」两字触发），供 web_check_ask.mjs 做确定性断言。
//
// 设计说明见 docs/qa-design.md：材料挑选 → 组织答案 → 逐字核出处 → 静默降级。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const WEB = path.join(ROOT, 'web');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const MOCK = process.env.SHIKE_QA_MOCK === '1';
const BASE = (process.env.SHIKE_QA_BASE || 'https://desktop-p7h5ufc.tail1d371c.ts.net/v1').replace(/\/+$/, '');
const ENGINE = process.env.SHIKE_QA_ENGINE || 'Qwen4-35B-A3B';
const TIMEOUT_MS = Number(process.env.SHIKE_QA_TIMEOUT || 15000);
const MAX_Q = 300;
const MAX_DOCS = 8;
const MAX_DOC_TEXT = 420;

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
    if (!d || quote.length < 4) {
      dropped.push({ id: String((c && c.id) || '?'), reason: d ? '引文太短' : '没有这条材料' });
      return;
    }
    if (norm(d.text).indexOf(norm(quote).slice(0, 20)) >= 0) {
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

function json(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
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
    json(res, 429, { ok: false, code: 'RATE', message: '问得太快了，歇一下再问。' });
    return;
  }
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    json(res, 400, { ok: false, code: 'BAD_BODY', message: '请求格式不对。' });
    return;
  }
  const question = String(body.question || '').trim().slice(0, MAX_Q);
  if (question.length < 2) {
    json(res, 400, { ok: false, code: 'BAD_QUESTION', message: '先写一句要问的。' });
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
    json(res, 400, { ok: false, code: 'NO_CONTEXT', message: '没有可查的材料。' });
    return;
  }
  if (!MOCK && !CRED) {
    json(res, 503, { ok: false, code: 'NO_CRED', message: '服务没配凭据（.secrets/credential 或 SHIKE_QA_KEY）。' });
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
    json(res, 502, {
      ok: false,
      code: /abort/i.test(msg) ? 'TIMEOUT' : 'UPSTREAM',
      message: '这一讲暂时组织不出答案（' + msg.slice(0, 120) + '）',
    });
    return;
  }

  const { kept, dropped } = auditCitations(parsed, docs);
  json(res, 200, {
    ok: true,
    answer: String(parsed.answer || '').slice(0, 600),
    citations: kept,
    dropped: dropped.length,
    droppedReasons: dropped.map((d) => d.reason),
    insufficient: !!parsed.insufficient,
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '600',
    });
    res.end();
    return;
  }
  if (url.pathname === '/api/health') {
    json(res, 200, { ok: true, name: 'shike', ready: MOCK || !!CRED });
    return;
  }
  if (url.pathname === '/api/ask') {
    if (req.method !== 'POST') {
      json(res, 405, { ok: false, code: 'METHOD', message: '用 POST。' });
      return;
    }
    handleAsk(req, res).catch((e) => json(res, 500, { ok: false, code: 'INTERNAL', message: redact(e && e.message, CRED) }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    json(res, 404, { ok: false, code: 'NOT_FOUND' });
    return;
  }
  serveStatic(req, res);
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('[qa] 端口 ' + PORT + ' 已被别的程序占用（可能是另一个项目的本地服务）。');
    console.error('[qa] 先关掉它，或换端口：PowerShell 里 $env:PORT=8791; node tools/qa_service.mjs');
  } else {
    console.error('[qa] 启动失败：', e && e.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[qa] 拾课问答服务 ${HOST}:${PORT}`);
  console.log(`[qa] 凭据 ${MOCK ? 'fixture（MOCK 模式）' : CRED ? '已加载' : '未配置'}`);
  console.log(`[qa] 打开 http://${HOST}:${PORT}/ （同一个端口既发页面又答问题）`);
  if (!MOCK && !CRED) console.warn('[qa] 没有凭据：页面会静默用本地材料作答');
});
