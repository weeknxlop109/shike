// 拾课 · 公开链接读取的安全边界
//
// 课程表「从链接导入」只读用户贴进来的公开 URL。服务就住在用户的本机，
// 如果什么都不拦，这个端点会变成访问本机/内网服务的跳板，所以这里做三件事：
//   1) 只接受 http/https，拒绝带账号密码的 URL；
//   2) 域名解析出的所有地址都必须是公网地址（IPv4 与 IPv6 都查）；
//   3) 跳转逐跳重新校验，最多 3 跳，超时 10s，正文最多 1 MiB。
//
// 说明：DNS 解析与实际连接之间仍有极小的重绑定窗口；默认只监听回环地址，
// 且只有本页面能带允许的 Origin 调用，风险与普通「本机抓取」工具相同。
// 自检时可用 SHIKE_FETCH_ALLOW_PRIVATE=1 放开内网（仅测试，勿在正式环境打开）。

import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_URL_LENGTH = 2048;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 3;

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  err.userMessage = message;
  return err;
}

function isPrivateIPv4(ip) {
  const parts = ip.split('.').map((x) => Number(x));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24 + 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // 组播 + 保留 + 广播
  return false;
}

function stripZone(ip) {
  const s = String(ip || '').trim().toLowerCase();
  const i = s.indexOf('%');
  return i >= 0 ? s.slice(0, i) : s;
}

/** 任何未知/畸形地址都按「不允许」处理 */
export function isPrivateAddress(ip) {
  const s = stripZone(ip).replace(/^\[|\]$/g, '');
  if (net.isIPv4(s)) return isPrivateIPv4(s);
  if (s.startsWith('::ffff:')) {
    const v4 = s.slice(7);
    if (net.isIPv4(v4)) return isPrivateIPv4(v4);
  }
  if (!net.isIPv6(s)) return true;
  if (s === '::' || s === '::1') return true;
  if (/^fe[89ab]/.test(s)) return true; // fe80::/10 链路本地
  if (/^f[cd]/.test(s)) return true; // fc00::/7 唯一本地
  if (/^ff/.test(s)) return true; // 组播
  if (/^fec|^fed|^fee|^fef/.test(s)) return true; // 已废弃的站点本地
  if (/^64:ff9b:1:/i.test(s)) return true; // 本地 NAT64
  return false;
}

/**
 * 校验 URL 是否是可以让本机服务去读的公开地址。
 * @returns {Promise<URL>} 规范化后的 URL
 */
export async function assertPublicHttpUrl(raw, { allowPrivate = false } = {}) {
  const text = String(raw || '').trim();
  if (!text || text.length > MAX_URL_LENGTH) throw fail('BAD_URL', '链接格式不对：太短或太长。');
  let url;
  try {
    url = new URL(text);
  } catch {
    throw fail('BAD_URL', '链接格式不对，要以 http:// 或 https:// 开头。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw fail('BAD_URL', '只支持 http:// 或 https:// 开头的公开链接。');
  }
  if (url.username || url.password) throw fail('BAD_URL', '链接里不要带账号密码；需要登录的教务系统请用粘贴导入。');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) throw fail('BAD_URL', '链接里没有域名。');

  const literal = net.isIP(host);
  if (literal) {
    if (!allowPrivate && isPrivateAddress(host)) {
      throw fail('PRIVATE', '这个地址指向本机或内网，服务不会去读。只支持公开的课程表链接。');
    }
    return url;
  }

  let addrs;
  try {
    addrs = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw fail('DNS', '域名解析不了：' + host + '。检查链接是否正确。');
  }
  if (!addrs.length) throw fail('DNS', '域名解析不了：' + host + '。');
  if (!allowPrivate && addrs.some((a) => isPrivateAddress(a.address))) {
    throw fail('PRIVATE', '这个地址指向本机或内网，服务不会去读。只支持公开的课程表链接。');
  }
  return url;
}

function looksLikeTimetableContentType(contentType, url) {
  const t = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (/^text\//.test(t)) return true; // text/html、text/calendar、text/csv、text/plain
  if (t === 'application/json' || t === 'application/ics' || t === 'application/calendar+json' || t === 'application/ld+json') return true;
  if (!t || t === 'application/octet-stream') {
    // 有些静态托管把 .ics 当二进制发；只认扩展名，避免误读别的文件
    try {
      const p = new URL(url).pathname.toLowerCase();
      return /\.(ics|ical|csv|json|html?|txt)$/.test(p);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * 读取一个公开链接的文本正文。
 * @returns {Promise<{url:string, contentType:string, text:string, bytes:number}>}
 */
export async function fetchPublicText(raw, options = {}) {
  const {
    allowPrivate = false,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
  } = options;
  let target;
  try {
    target = new URL(String(raw || '').trim());
  } catch {
    throw fail('BAD_URL', '链接格式不对，要以 http:// 或 https:// 开头。');
  }

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    target = await assertPublicHttpUrl(target.href, { allowPrivate });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(target, {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          accept: 'text/calendar,text/csv,application/json,text/html,text/plain;q=0.9,*/*;q=0.1',
          'user-agent': 'ShiKe-Timetable-Importer/1.0',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (res.body) await res.body.cancel().catch(() => {});
        if (!loc) throw fail('HTTP', '链接返回了一个没有目标的跳转（HTTP ' + res.status + '）。');
        if (hop === maxRedirects) throw fail('REDIRECT', '链接跳转次数太多，先确认最终地址再试。');
        target = new URL(loc, target);
        continue;
      }
      if (!res.ok) {
        if (res.body) await res.body.cancel().catch(() => {});
        throw fail('HTTP', '链接打不开（HTTP ' + res.status + '）。需要登录或被禁止访问的页面，请改用「粘贴」导入。');
      }
      const ct = res.headers.get('content-type') || '';
      if (!looksLikeTimetableContentType(ct, target)) {
        if (res.body) await res.body.cancel().catch(() => {});
        throw fail('CONTENT_TYPE', '这个链接返回的不是网页或文本课程表（' + (ct.split(';')[0] || '未知类型') + '）。');
      }
      const reader = res.body && res.body.getReader ? res.body.getReader() : null;
      if (!reader) throw fail('FETCH', '链接没有返回内容。');
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw fail('TOO_LARGE', '文件太大（超过 ' + (maxBytes / 1024 / 1024).toFixed(0) + ' MB），请改用文件导入。');
        }
        chunks.push(Buffer.from(value));
      }
      if (!total) throw fail('EMPTY', '链接返回的是空内容。');
      const buf = Buffer.concat(chunks);
      const charset = (/charset\s*=\s*["']?([\w-]+)/i.exec(ct) || [])[1];
      let text;
      try {
        text = new TextDecoder(charset || 'utf-8').decode(buf);
      } catch {
        text = new TextDecoder('utf-8').decode(buf);
      }
      return { url: target.href, contentType: ct, text, bytes: total };
    } catch (e) {
      if (e && e.userMessage) throw e;
      if (ctrl.signal.aborted) throw fail('TIMEOUT', '链接读取超时，稍后再试，或改用粘贴导入。');
      const cause = e && e.cause;
      throw fail('FETCH', '链接连不上' + (cause && cause.code ? '（' + cause.code + '）' : '') + '。检查链接，或改用粘贴导入。');
    } finally {
      clearTimeout(timer);
    }
  }
  throw fail('REDIRECT', '链接跳转次数太多，先确认最终地址再试。');
}
