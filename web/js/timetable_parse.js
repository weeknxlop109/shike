/* 拾课课程表：纯解析、校验、周次与导入差异计划。
   不碰 DOM、不读存储；浏览器挂在 window.ShikeTimetableParse，Node 里 require 同一份（自检用）。 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ShikeTimetableParse = api;
})(typeof globalThis !== 'undefined' ? globalThis : null, function () {
  'use strict';

  const MAX_WEEKS = 60;
  const MAX_ROWS = 300;
  const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
  const DAY_MAP = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

  const COURSE_KEYS = ['course', 'courseName', 'title', 'subject', 'name', '课程名', '课程名称', '课程', '科目', '名称'];
  const WEEKDAY_KEYS = ['weekday', 'day', '周几', '星期', '上课星期', '星期几'];
  const START_KEYS = ['startTime', 'start', '开始', '开始时间', '上课开始时间'];
  const END_KEYS = ['endTime', 'end', '结束', '结束时间', '下课时间'];
  const TIME_KEYS = ['time', 'timeText', '时间', '上课时间', '上课时段', '时段'];
  const LOCATION_KEYS = ['location', 'room', 'place', '地点', '教室', '上课地点', '上课教室'];
  const TEACHER_KEYS = ['teacher', 'instructor', '教师', '老师', '任课教师', '任课老师'];
  const WEEK_KEYS = ['weeksText', 'weeks', 'week', '周次', '周数', '上课周次', '上课周'];

  function str(v) { return v == null ? '' : String(v); }
  function clean(v) {
    return str(v)
      .replace(/\u00a0/g, ' ')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function nfkc(v) {
    const s = str(v);
    try { return s.normalize('NFKC'); } catch (e) { return s; }
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function value(row, names) {
    for (const name of names) {
      if (row && row[name] != null && String(row[name]).trim() !== '') return String(row[name]).trim();
    }
    return '';
  }

  function dayOf(value) {
    const s = clean(value).toLowerCase();
    if (/^[1-7]$/.test(s)) return Number(s);
    const m = toNfkcLower(s).match(/^(?:星期|周|礼拜)?\s*([一二三四五六日天1-7])$/);
    if (!m) return null;
    const c = m[1];
    if (/^[1-7]$/.test(c)) return Number(c);
    return DAY_MAP[c] || null;
  }
  function toNfkcLower(v) { return nfkc(clean(v)).toLowerCase().replace(/\s+/g, ''); }

  function validTime(value) {
    const s = nfkc(value).replace(/\s+/g, '').replace(/：/g, ':');
    const m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return pad2(h) + ':' + pad2(min);
  }
  function minutes(time) {
    const p = String(time).split(':');
    return Number(p[0]) * 60 + Number(p[1]);
  }
  function timeRangeIn(value) {
    const t = nfkc(value).replace(/：/g, ':').replace(/\s+/g, ' ');
    const m = t.match(/(\d{1,2})\s*:\s*(\d{2})\s*[-~—–至到]\s*(\d{1,2})\s*:\s*(\d{2})/);
    if (!m) return null;
    const start = validTime(m[1] + ':' + m[2]);
    const end = validTime(m[3] + ':' + m[4]);
    if (!start || !end) return null;
    return { startTime: start, endTime: end, text: m[0] };
  }

  /* 第 1-2 节的缺省作息。没有明确钟点时，由它补出起止时间；页面和提示会说明是“按默认作息补上”。 */
  const DEFAULT_PERIOD_TIMES = [
    ['08:00', '08:45'], ['08:55', '09:40'], ['10:00', '10:45'], ['10:55', '11:40'],
    ['14:00', '14:45'], ['14:55', '15:40'], ['16:00', '16:45'], ['16:55', '17:40'],
    ['19:00', '19:45'], ['19:55', '20:40'], ['20:50', '21:35'], ['21:45', '22:30']
  ];
  const PERIOD_SOURCE = '(?:\\[\\s*(\\d{1,2})\\s*[-~—–至到]\\s*(\\d{1,2})\\s*\\]\\s*节?|第\\s*(\\d{1,2})\\s*[-~—–至到]\\s*(\\d{1,2})\\s*节|(?:第\\s*)?(\\d{1,2})\\s*[-~—–至到]\\s*(\\d{1,2})\\s*节|第\\s*(\\d{1,2})\\s*节|\\[\\s*(\\d{1,2})\\s*\\]\\s*节?|(\\d{1,2})\\s*节)';

  function periodInfoFromMatch(m) {
    const aRaw = m[1] || m[3] || m[5] || m[7] || m[8] || m[9];
    const bRaw = m[2] || m[4] || m[6] || aRaw;
    const a = Number(aRaw);
    const b = Number(bRaw);
    let startTime = '';
    let endTime = '';
    let mapped = false;
    if (a >= 1 && b >= 1 && a <= b && b <= DEFAULT_PERIOD_TIMES.length) {
      startTime = DEFAULT_PERIOD_TIMES[a - 1][0];
      endTime = DEFAULT_PERIOD_TIMES[b - 1][1];
      mapped = true;
    }
    return { text: clean(m[0]), startTime, endTime, a, b, mapped };
  }

  function periodMatches(value) {
    const t = nfkc(str(value));
    const re = new RegExp(PERIOD_SOURCE, 'g');
    const out = [];
    let m;
    while ((m = re.exec(t))) {
      const info = periodInfoFromMatch(m);
      info.index = m.index;
      info.end = re.lastIndex;
      out.push(info);
    }
    return out;
  }

  function periodAt(value) {
    const list = periodMatches(value);
    return list.length ? list[0] : null;
  }

  function periodStrip(value) {
    return nfkc(str(value)).replace(new RegExp(PERIOD_SOURCE, 'g'), ' ');
  }

  function periodsTimeRange(list) {
    let first = null;
    let last = null;
    let text = '';
    for (const p of list || []) {
      if (!p) continue;
      if (!text) text = p.text;
      if (!p.mapped) continue;
      if (!first) first = p;
      last = p;
    }
    if (!first || !last) return { startTime: '', endTime: '', mapped: false, text };
    return { startTime: first.startTime, endTime: last.endTime, mapped: true, text };
  }

  /* ── 周次 ─────────────────────────────────────────────── */

  function weeksError() {
    return '周次格式看不懂（例：1-16周、1-16单周、2,4,8周）';
  }

  function compactWeekSplits(digits) {
    const out = [];
    function go(pos, prev, acc) {
      if (out.length > 1) return;
      if (pos === digits.length) { out.push(acc.slice()); return; }
      for (let len = 1; len <= 2 && pos + len <= digits.length; len += 1) {
        const piece = digits.slice(pos, pos + len);
        if (piece.length > 1 && piece[0] === '0') continue;
        const n = Number(piece);
        if (n < 1 || n > MAX_WEEKS || n <= prev) continue;
        acc.push(n);
        go(pos + len, n, acc);
        acc.pop();
        if (out.length > 1) return;
      }
    }
    go(0, 0, []);
    return out;
  }

  function parseWeeks(input) {
    if (input == null) return { ok: true, weeks: null };
    if (Array.isArray(input)) {
      const nums = [];
      for (const x of input) {
        const s = clean(x);
        if (!/^\d{1,2}$/.test(s)) return { ok: false, weeks: null, error: weeksError() };
        const n = Number(s);
        if (n < 1 || n > MAX_WEEKS) return { ok: false, weeks: null, error: '周次须在 1-' + MAX_WEEKS + ' 之间' };
        nums.push(n);
      }
      const uniq = Array.from(new Set(nums)).sort((a, b) => a - b);
      return { ok: true, weeks: uniq.length ? uniq : null };
    }
    let compact = nfkc(input).trim().replace(/\s+/g, '');
    if (!compact) return { ok: true, weeks: null };
    if (/^(?:每|全|全部|all|allweeks)(?:周|周次)?$/i.test(compact)) return { ok: true, weeks: null };
    compact = compact.replace(/第/g, '').replace(/周次?/g, '');
    if (!compact) return { ok: true, weeks: null };
    const hasOdd = /单/.test(compact);
    const hasEven = /双/.test(compact);
    if (hasOdd && hasEven) return { ok: false, weeks: null, error: weeksError() };
    const parity = hasOdd ? 'odd' : hasEven ? 'even' : null;
    let body = compact.replace(/[单双]/g, '').replace(/[（）()【】\[\]{}]/g, '').trim();
    if (!body) return { ok: false, weeks: null, error: weeksError() };
    const set = new Set();
    for (const part of body.split(/[、,，;；\/]+/).filter(Boolean)) {
      const p = part.replace(/^[-~—–至到]+|[-~—–至到]+$/g, '');
      let ranges = null;
      const m = p.match(/^(\d{1,2})(?:[-~—–至到](\d{1,2}))?$/);
      if (m) {
        const a = Number(m[1]);
        const b = m[2] ? Number(m[2]) : a;
        ranges = [[a, b]];
      } else if (/^\d{3,}$/.test(p)) {
        const splits = compactWeekSplits(p);
        if (!splits.length) return { ok: false, weeks: null, error: weeksError() };
        if (splits.length > 1) return { ok: false, weeks: null, error: '周次连写有歧义（' + p + '）：请用逗号分开，例如 7,9,12,14周' };
        ranges = splits[0].map((n) => [n, n]);
      } else {
        return { ok: false, weeks: null, error: weeksError() };
      }
      for (const [a, b] of ranges) {
        if (a < 1 || b < 1 || a > MAX_WEEKS || b > MAX_WEEKS || b < a) {
          return { ok: false, weeks: null, error: '周次须在 1-' + MAX_WEEKS + ' 之间，且前小后大' };
        }
        for (let n = a; n <= b; n += 1) {
          if (parity === 'odd' && n % 2 === 0) continue;
          if (parity === 'even' && n % 2 === 1) continue;
          set.add(n);
        }
      }
    }
    if (!set.size) return { ok: false, weeks: null, error: weeksError() };
    return { ok: true, weeks: Array.from(set).sort((a, b) => a - b) };
  }

  function formatWeeks(weeks) {
    if (!Array.isArray(weeks) || !weeks.length) return '每周';
    const list = Array.from(new Set(weeks.map(Number).filter((n) => Number.isInteger(n) && n > 0))).sort((a, b) => a - b);
    if (!list.length) return '每周';
    if (list.length === 1) return list[0] + '周';
    const diffs = [];
    for (let i = 1; i < list.length; i += 1) diffs.push(list[i] - list[i - 1]);
    if (diffs.every((d) => d === 1)) return list[0] + '-' + list[list.length - 1] + '周';
    if (diffs.every((d) => d === 2)) {
      return list[0] + '-' + list[list.length - 1] + '周(' + (list[0] % 2 ? '单' : '双') + ')';
    }
    // 混合列表：连续的写成区间，奇数步长的单列出来
    const parts = [];
    let a = list[0];
    let b = list[0];
    for (let i = 1; i <= list.length; i += 1) {
      const cur = list[i];
      if (cur != null && cur === b + 1) { b = cur; continue; }
      parts.push(a === b ? String(a) : a + '-' + b);
      a = cur;
      b = cur;
    }
    return parts.join(',') + '周';
  }

  /* ── 学期与日期 ───────────────────────────────────────── */

  function parseIsoDate(value) {
    const s = nfkc(value).trim().replace(/[./]/g, '-');
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const date = new Date(y, mo - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
    const dayNum = Math.floor(Date.UTC(y, mo - 1, d) / 86400000);
    return { y, mo, d, iso: y + '-' + pad2(mo) + '-' + pad2(d), dayNum, dow: date.getDay() || 7 };
  }
  function isoDateOf(input) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function dayNumOfIsoDate(value) {
    const d = parseIsoDate(value);
    return d ? d.dayNum : null;
  }

  function normalizeSemester(input) {
    if (input == null || input === '') return { ok: false, empty: true, semester: null, errors: [] };
    const r = typeof input === 'string' ? { name: input } : input;
    if (!r || typeof r !== 'object') return { ok: false, semester: null, errors: ['学期格式不对'] };
    const errors = [];
    const name = clean(value(r, ['name', 'semesterName', 'term', '学期', '学期名称', '名称'])) || '本学期';
    const startRaw = value(r, ['startDate', 'start', '开始日期', '开学日期', '第一周', '第1周']);
    const start = parseIsoDate(startRaw);
    if (!start) errors.push('学期开始日期须为有效日期（例：2026-09-07）');
    else if (start.dow !== 1) errors.push('第 1 周开始日期须为周一（换一个周一日期）');
    const twRaw = value(r, ['totalWeeks', 'weeks', '总周数']);
    const tw = twRaw === '' ? 20 : Number(twRaw);
    if (!Number.isInteger(tw) || tw < 1 || tw > MAX_WEEKS) errors.push('总周数须为 1-' + MAX_WEEKS + ' 的整数');
    if (errors.length) return { ok: false, semester: null, errors };
    return {
      ok: true,
      errors: [],
      semester: { name: name.slice(0, 40), startDate: start.iso, totalWeeks: tw },
    };
  }

  function weekIndexForDate(value, semester) {
    if (!semester || !semester.startDate) return null;
    const n = typeof value === 'number' ? value : dayNumOfIsoDate(value);
    const s = parseIsoDate(semester.startDate);
    if (n == null || !s) return null;
    const total = Number(semester.totalWeeks) || 0;
    const diff = n - s.dayNum;
    if (diff < 0) return null;
    const week = Math.floor(diff / 7) + 1;
    if (week < 1 || (total && week > total)) return null;
    return week;
  }
  function currentWeek(semester, now) {
    const d = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
    if (Number.isNaN(d.getTime())) return null;
    return weekIndexForDate(isoDateOf(d), semester);
  }

  /* ── 归一化、判重键、差异计划 ─────────────────────────── */

  function normalize(row, origin) {
    const r = row || {};
    const course = cleanCourse(value(r, COURSE_KEYS));
    const day = dayOf(value(r, WEEKDAY_KEYS));
    let startTime = validTime(value(r, START_KEYS));
    let endTime = validTime(value(r, END_KEYS));
    if (!startTime || !endTime) {
      const tr = timeRangeIn(value(r, TIME_KEYS));
      if (tr) {
        startTime = startTime || tr.startTime;
        endTime = endTime || tr.endTime;
      }
    }
    const location = clean(value(r, LOCATION_KEYS));
    const teacher = clean(value(r, TEACHER_KEYS));
    let weeksInput;
    if (Array.isArray(r.weeks) && r.weeks.length) weeksInput = r.weeks;
    else if (r.weeksText != null && String(r.weeksText).trim() !== '') weeksInput = r.weeksText;
    else if (r.weeks != null && String(r.weeks).trim() !== '' && !Array.isArray(r.weeks)) weeksInput = r.weeks;
    else weeksInput = value(r, WEEK_KEYS);
    const wk = parseWeeks(weeksInput);
    const errors = [];
    if (!course) errors.push('缺少课程名');
    if (!day) errors.push('星期须为 1-7 或周一至周日');
    if (!startTime) errors.push('还缺开始时间（例 08:00）');
    if (!endTime) errors.push('还缺结束时间（例 09:40）');
    if (startTime && endTime && minutes(endTime) <= minutes(startTime)) errors.push('结束时间必须晚于开始时间');
    if (!wk.ok) errors.push(wk.error || weeksError());
    if (errors.length) return { ok: false, errors, raw: row };
    return {
      ok: true,
      course,
      weekday: day,
      startTime,
      endTime,
      location,
      teacher,
      weeks: wk.weeks,
      origin: origin || 'manual',
      createdAt: Date.now(),
    };
  }

  function key(row) {
    const weeksKey = Array.isArray(row.weeks) && row.weeks.length ? row.weeks.join(',') : '*';
    return [nfkc(clean(row.course)).toLowerCase(), row.weekday, row.startTime, row.endTime, weeksKey].join('|');
  }

  function sameAttrs(a, b) {
    return clean(a && a.location) === clean(b && b.location) && clean(a && a.teacher) === clean(b && b.teacher);
  }

  function planImport(courses, incoming, mode) {
    const list = Array.isArray(courses) ? courses : [];
    const existing = new Map();
    list.forEach((c) => existing.set(key(c), c));
    const adds = [];
    const updates = [];
    const same = [];
    const duplicates = [];
    const seen = new Set();
    (Array.isArray(incoming) ? incoming : []).forEach((row) => {
      if (!row) return;
      const k = key(row);
      if (seen.has(k)) { duplicates.push(row); return; }
      seen.add(k);
      if (mode === 'replace') { adds.push(row); return; }
      const cur = existing.get(k);
      if (!cur) adds.push(row);
      else if (sameAttrs(cur, row)) same.push(row);
      else updates.push({ before: cur, after: row });
    });
    return { adds, updates, same, duplicates };
  }

  /* ── 导入草稿 ─────────────────────────────────────────── */

  function finalizeDraft(source, rows, extra) {
    const warnings = Array.isArray(extra && extra.warnings) ? extra.warnings.slice() : [];
    let out = rows;
    if (out.length > MAX_ROWS) {
      warnings.push('内容超过 ' + MAX_ROWS + ' 行，只保留了前 ' + MAX_ROWS + ' 行，请分批导入。');
      out = out.slice(0, MAX_ROWS);
    }
    const outDraft = {
      source: { kind: (source && source.kind) || 'text', label: (source && source.label) || '' },
      rows: out,
      semester: (extra && extra.semester) || null,
      warnings,
      mode: 'merge',
      at: Date.now(),
    };
    if (extra) {
      if (typeof extra.sourceText === 'string' && extra.sourceText.trim()) outDraft.sourceText = extra.sourceText.slice(0, 60000);
      if (Array.isArray(extra.skippedLines) && extra.skippedLines.length) {
        outDraft.skippedLines = extra.skippedLines.slice(0, 300).map((line) => ({
          line: Number(line && line.line) || 0,
          text: String((line && line.text) || '').replace(/\s+/g, ' ').trim().slice(0, 300),
        })).filter((line) => line.text);
      }
    }
    return outDraft;
  }

  function draftRowFromInput(input, origin, ref, raw, note) {
    const n = normalize(input, origin || 'import');
    return {
      ref: ref || '',
      raw: raw == null ? '' : String(raw).replace(/\s+/g, ' ').trim().slice(0, 240),
      input,
      ok: n.ok === true,
      errors: n.ok ? [] : n.errors.slice(),
      note: note ? String(note) : '',
      norm: n.ok ? n : null,
      include: true,
      origin: origin || 'import',
    };
  }

  function makeDraftRow(fields, origin, ref, raw) {
    const f = fields || {};
    const day = dayOf(f.weekday);
    let start = clean(f.startTime);
    let end = clean(f.endTime);
    if ((!start || !end) && f.timeText) {
      const tr = timeRangeIn(f.timeText) || periodsTimeRange(periodMatches(f.timeText));
      if (tr && tr.startTime && tr.endTime) { start = start || tr.startTime; end = end || tr.endTime; }
    }
    let weeksText = '';
    if (Array.isArray(f.weeks)) {
      const wk = parseWeeks(f.weeks);
      weeksText = wk.ok && wk.weeks ? formatWeeks(wk.weeks) : f.weeks.map((x) => clean(x)).join(',');
    } else if (f.weeks != null && String(f.weeks).trim() !== '') {
      weeksText = String(f.weeks).trim();
    } else if (f.weeksText != null) {
      weeksText = String(f.weeksText).trim();
    }
    const input = {
      course: cleanCourse(f.course),
      weekday: day ? String(day) : clean(f.weekday),
      startTime: start,
      endTime: end,
      location: clean(f.location),
      weeksText,
      teacher: clean(f.teacher),
    };
    return draftRowFromInput(input, origin, ref, raw, f.note);
  }

  /* ── 文本行 ───────────────────────────────────────────── */

  const WEEK_TOKEN_SOURCE = [
    '(?:第\\s*)?\\d{1,2}(?:\\s*[-~—–至到]\\s*\\d{1,2})?(?:\\s*[、,，/]\\s*\\d{1,2}(?:\\s*[-~—–至到]\\s*\\d{1,2})?)*\\s*[（(【\\[]\\s*(?:周|单周|双周)\\s*[)）】\\]]',
    '(?:第\\s*)?\\d{1,2}(?:\\s*[-~—–至到]\\s*\\d{1,2})?(?:\\s*[、,，/]\\s*\\d{1,2}(?:\\s*[-~—–至到]\\s*\\d{1,2})?)*\\s*周(?:次)?\\s*(?:[（(【\\[]?\\s*[单双]周?\\s*[)）】\\]]?)?',
    '\\d{3,}(?:\\s*周(?:次)?|\\s*[（(【\\[]\\s*(?:周|单周|双周)\\s*[)）】\\]])',
    '\\d{1,2}\\s*[-~—–至到]\\s*\\d{1,2}\\s*[单双]周'
  ].join('|');

  function weekTokensOf(line) {
    const found = [];
    const re = new RegExp(WEEK_TOKEN_SOURCE, 'g');
    const text = line.replace(re, (m) => {
      const t = clean(m);
      if (t) found.push(t);
      return ' ';
    });
    return { text, tokens: found };
  }

  function daysOfText(line) {
    const days = new Set();
    let text = line.replace(/(?:星期|周|礼拜)\s*([一二三四五六日天1-7])\s*(?:至|到|~|-|—|–)\s*(?:星期|周|礼拜)?\s*([一二三四五六日天1-7])/g, (m, a, b) => {
      const da = dayOf(a);
      const db = dayOf(b);
      if (da && db) {
        if (da <= db) for (let d = da; d <= db; d += 1) days.add(d);
        else {
          for (let d = da; d <= 7; d += 1) days.add(d);
          for (let d = 1; d <= db; d += 1) days.add(d);
        }
      }
      return ' ';
    });
    text = text.replace(/(?:星期|周|礼拜)\s*([一二三四五六日天1-7])/g, (m, a) => {
      const d = dayOf(a);
      if (d) days.add(d);
      return ' ';
    });
    return { text, days: Array.from(days).sort((a, b) => a - b) };
  }

  function extractTimeRange(text) {
    const m = text.match(/(\d{1,2})\s*:\s*(\d{2})\s*[-~—–至到]\s*(\d{1,2})\s*:\s*(\d{2})/);
    if (!m) return { text, range: null };
    const start = validTime(m[1] + ':' + m[2]);
    const end = validTime(m[3] + ':' + m[4]);
    return {
      text: text.replace(m[0], ' '),
      range: { startTime: start || '', endTime: end || '', raw: m[0] },
    };
  }

  function looksRoom(token) {
    let t = clean(token);
    if (!t || t.length > 20) return false;
    t = nfkc(t).replace(/\s+/g, '');
    if (/^@/.test(t)) return true;
    if (/^[A-Za-z]{1,4}-?\d{1,4}[A-Za-z]?$/.test(t)) return true;
    if (/^\d{3,4}$/.test(t)) return true;
    if (/\d/.test(t) && /(?:楼|教|室|馆|区|栋|座|层)/.test(t)) return true;
    if (t.length <= 10 && /(?:操场|体育场|体育馆|实验室|报告厅|礼堂|游泳馆|食堂|球场|田径场)$/.test(t)) return true;
    return false;
  }

  function stripCourseLable(text) {
    return clean(text).replace(/^(?:课程名称|课程名|课程|科目|名称)\s*[:：]\s*/, '').trim();
  }
  function cleanCourse(text) {
    // 周次从“大学英语（1-16周）”里抽走后，会剩下空括号
    return stripCourseLable(clean(text).replace(/[（(【\[]\s*[)）】\]]/g, ' '));
  }

  function parseTextLine(line, origin, ref, raw) {
    let t = clean(nfkc(line).replace(/\u00a0/g, ' '));
    const rows = [];
    if (!t) return rows;
    const wk = weekTokensOf(t);
    t = wk.text.replace(/(?:周次|周数|上课周次|上课周)\s*[:：]\s*/g, ' ');
    const dy = daysOfText(t);
    t = dy.text;
    if (!dy.days.length) return rows;
    const tr = extractTimeRange(t);
    t = tr.text;
    let periodText = '';
    let periodRange = null;
    const pms = periodMatches(t);
    if (!tr.range && pms.length) {
      periodText = pms[0].text;
      periodRange = periodsTimeRange(pms);
      t = periodStrip(t);
    }
    const startTime = tr.range ? tr.range.startTime : periodRange ? periodRange.startTime : '';
    const endTime = tr.range ? tr.range.endTime : periodRange ? periodRange.endTime : '';
    const hasPeriod = pms.length > 0;
    let teacher = '';
    const tm = t.match(/(?:任课教师|任课老师|教师|老师)\s*[:：]\s*([^\s,，;；|]+)/);
    if (tm) { teacher = clean(tm[1]); t = t.replace(tm[0], ' '); }
    else {
      const tm2 = t.match(/([\u4e00-\u9fa5·]{1,8})\s*(副教授|教授|讲师|助教|老师)/);
      if (tm2) { teacher = clean(tm2[0]); t = t.replace(tm2[0], ' '); }
    }
    let location = '';
    const lm = t.match(/(?:上课地点|地点|教室|room)\s*[:：]\s*([^\s,，;；|]+)/i);
    if (lm) { location = clean(lm[1]); t = t.replace(lm[0], ' '); }
    else {
      const am = t.match(/@\s*([^\s,，;；|]+)/);
      if (am) { location = clean(am[1]); t = t.replace(am[0], ' '); }
    }
    t = clean(t).replace(/^[-—–:：,，;；|/]+|[-—–:：,，;；|/]+$/g, '').trim();
    if (!location) {
      const bm = t.match(/^(.*?)\s*[（(【\[]\s*([^()（）【】[\]]{1,18})\s*[)）】\]]$/);
      if (bm && bm[1] && looksRoom(bm[2])) { t = clean(bm[1]); location = clean(bm[2]); }
    }
    if (!location) {
      const tokens = t.split(/\s+/).filter(Boolean);
      if (tokens.length >= 2) {
        if (looksRoom(tokens[0]) && !looksRoom(tokens[tokens.length - 1])) location = tokens.shift();
        else if (looksRoom(tokens[tokens.length - 1])) location = tokens.pop();
        t = tokens.join(' ');
      }
    }
    const course = cleanCourse(t);
    // OCR 常把整行星期表头当课程：多星期且没有具体时间/节次的，按表头/无效行处理，原文仍留给预览。
    const beyondDays = clean(daysOfText(course).text);
    const noisyHeader = !clean(beyondDays.replace(/[星期礼拜周一二三四五六日天1-7\s]/g, ''));
    if (!tr.range && !hasPeriod && dy.days.length >= 2 && (!beyondDays || dy.days.length >= 3 || noisyHeader)) return rows;
    if (!course && !tr.range && !hasPeriod) return rows;
    const weeksText = wk.tokens.length ? wk.tokens.join(',') : '';
    const note = hasPeriod && !tr.range && !(periodRange && periodRange.mapped)
      ? '只写了节次（' + periodText + '），没对上默认作息时间'
      : (periodRange && periodRange.mapped && !tr.range ? '没写钟点，按默认作息补成 ' + startTime + '-' + endTime : '');
    dy.days.forEach((d) => {
      rows.push(makeDraftRow({
        course,
        weekday: d,
        startTime,
        endTime,
        location,
        teacher,
        weeksText,
        note,
      }, origin, ref + (dy.days.length > 1 ? ' · 周' + DAY_NAMES[d - 1] : ''), raw));
    });
    return rows;
  }

  function parseTabLine(line, origin, ref, raw) {
    if (!/\t/.test(line)) return null;
    const cells = line.split(/\t+/).map((c) => clean(nfkc(c)));
    if (cells.length < 3) return null;
    const dayIdx = cells.findIndex((c) => c && dayOf(c) && /^(?:[1-7]|(?:星期|周|礼拜)\s*[一二三四五六日天])$/i.test(c));
    if (dayIdx < 0) return null;
    let timeIdx = cells.findIndex((c, i) => i !== dayIdx && timeRangeIn(c));
    let startTime = '';
    let endTime = '';
    if (timeIdx >= 0) {
      const tr = timeRangeIn(cells[timeIdx]);
      startTime = tr.startTime;
      endTime = tr.endTime;
    } else {
      let periodIdx = -1;
      let periodRange = null;
      cells.forEach((c, i) => {
        if (i === dayIdx || periodRange) return;
        if (!c || !periodAt(c)) return;
        if (clean(periodStrip(c))) return;
        periodRange = periodsTimeRange(periodMatches(c));
        periodIdx = i;
      });
      if (periodRange) {
        startTime = periodRange.startTime;
        endTime = periodRange.endTime;
        timeIdx = periodIdx;
      }
      if (!startTime || !endTime) {
        const singles = [];
        cells.forEach((c, i) => {
          const t = validTime(c);
          if (i !== dayIdx && t) singles.push({ i, t });
        });
        if (singles.length >= 2) {
          startTime = singles[0].t;
          endTime = singles[1].t;
          timeIdx = singles[0].i;
        }
      }
    }
    if (!startTime && !endTime) return null;
    const skip = new Set([dayIdx, timeIdx].filter((i) => i >= 0));
    // 第二个单时间列也算已用
    if (timeIdx >= 0) {
      cells.forEach((c, i) => { if (i !== dayIdx && i !== timeIdx && validTime(c)) skip.add(i); });
    }
    let weeksText = '';
    let teacher = '';
    let location = '';
    const candidates = [];
    cells.forEach((c, i) => {
      if (skip.has(i) || !c) return;
      const wk = weekTokensOf(c);
      let rest = clean(wk.text);
      if (wk.tokens.length) {
        if (!weeksText) weeksText = wk.tokens.join(',');
        if (!rest) return;
      }
      const tm = rest.match(/^(?:任课教师|教师|老师)\s*[:：]\s*(.+)$/);
      if (tm) { if (!teacher) teacher = clean(tm[1]); return; }
      if (/老师$/.test(rest) && rest.length <= 8) { if (!teacher) teacher = clean(rest); return; }
      const lm = rest.match(/^(?:上课地点|地点|教室|room)\s*[:：]\s*(.+)$/i);
      if (lm) { if (!location) location = clean(lm[1]); return; }
      if (looksRoom(rest)) { if (!location) location = clean(rest); else candidates.push(rest); return; }
      candidates.push(rest);
    });
    if (!candidates.length && !location) return null;
    const course = cleanCourse(candidates.shift() || '');
    const notes = [];
    if (candidates.length) notes.push('多出的列没解析：' + candidates.join(' / '));
    if (!startTime || !endTime) notes.push('时间列没读全');
    return [makeDraftRow({
      course,
      weekday: dayOf(cells[dayIdx]),
      startTime,
      endTime,
      location,
      teacher,
      weeksText,
      note: notes.join('；'),
    }, origin, ref, raw)];
  }

  function fromText(text, opts) {
    const o = opts || {};
    const origin = o.origin || 'text';
    const lines = str(text).replace(/\r\n?/g, '\n').split('\n');
    const rows = [];
    const skippedLines = [];
    let skipped = 0;
    lines.forEach((line, i) => {
      const raw = line.replace(/\u00a0/g, ' ');
      if (!raw.trim()) return;
      const ref = '第 ' + (i + 1) + ' 行';
      let produced = null;
      if (/\t/.test(raw)) produced = parseTabLine(raw, origin, ref, raw);
      if (!produced) produced = parseTextLine(raw, origin, ref, raw);
      if (produced && produced.length) rows.push.apply(rows, produced);
      else {
        skipped += 1;
        if (skippedLines.length < 300) skippedLines.push({ line: i + 1, text: raw.replace(/\s+/g, ' ').trim().slice(0, 300) });
      }
    });
    const warnings = [];
    if (rows.length && skipped) warnings.push('另有 ' + skipped + ' 行没有认出是课程；原文留在预览里，可以逐行加入修改。');
    if (!rows.length) warnings.push('没认出课程行。每行一门课，例如「高等数学 周一 08:00-09:40 A101」；也可以直接把网页表格或 Excel 表格复制进来。');
    return finalizeDraft({ kind: origin, label: o.label || '粘贴的文本' }, rows, { warnings, sourceText: str(text), skippedLines });
  }

  /* ── CSV / TSV ────────────────────────────────────────── */

  function detectDelimiter(source) {
    const line = str(source).split(/\r?\n/).find((l) => l.trim()) || '';
    const counts = { ',': 0, '\t': 0, ';': 0 };
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (!quoted && counts[ch] != null) counts[ch] += 1;
    }
    const best = ['\t', ';', ','].sort((a, b) => counts[b] - counts[a])[0];
    return best && counts[best] > 0 ? best : '';
  }

  function parseDelimited(source, delim) {
    const text = str(source).replace(/^\uFEFF/, '');
    const records = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '"') {
        if (quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = !quoted;
      } else if (ch === delim && !quoted) {
        row.push(cell); cell = '';
      } else if ((ch === '\n' || ch === '\r') && !quoted) {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        row.push(cell); cell = '';
        if (row.some((x) => clean(x))) records.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some((x) => clean(x))) records.push(row);
    return records;
  }

  const HEADER_ALIASES = [
    ['course', ['course', 'coursename', 'title', 'subject', 'name', '课程', '课程名', '课程名称', '科目', '名称']],
    ['weekday', ['weekday', 'day', '星期', '星期几', '周几', '上课星期']],
    ['startTime', ['starttime', 'start', '开始', '开始时间', '上课开始时间']],
    ['endTime', ['endtime', 'end', '结束', '结束时间', '下课时间']],
    ['timeText', ['time', 'timeText', '时间', '上课时间', '上课时段', '时段']],
    ['location', ['location', 'room', 'place', '地点', '教室', '上课地点', '上课教室']],
    ['teacher', ['teacher', 'instructor', '教师', '老师', '任课教师', '任课老师']],
    ['weeksText', ['weeks', 'week', 'weekstext', '周次', '周数', '上课周次', '上课周']],
  ];
  const HEADER_LOOKUP = new Map();
  HEADER_ALIASES.forEach(([field, aliases]) => aliases.forEach((a) => HEADER_LOOKUP.set(a.toLowerCase(), field)));

  function fieldOfHeader(cell) {
    const h = nfkc(clean(cell)).toLowerCase().replace(/\s+/g, '').replace(/[_-]/g, '');
    return HEADER_LOOKUP.get(h) || '';
  }
  function headerMapOf(cells) {
    const map = {};
    let count = 0;
    cells.forEach((c, i) => {
      const field = fieldOfHeader(c);
      if (field && map[field] == null) { map[field] = i; count += 1; }
    });
    return { map, count };
  }

  function fromCsv(text, opts) {
    const o = opts || {};
    const delim = o.delimiter || detectDelimiter(text) || ',';
    const records = parseDelimited(text, delim);
    const warnings = [];
    const rows = [];
    if (!records.length) {
      warnings.push('文件里没有读到内容。');
      return finalizeDraft({ kind: 'csv', label: o.label || 'CSV' }, rows, { warnings });
    }
    let headerIdx = -1;
    let headerMap = null;
    let headerCount = 0;
    for (let i = 0; i < Math.min(3, records.length); i += 1) {
      const hm = headerMapOf(records[i].map(clean));
      if (hm.count >= 2) { headerIdx = i; headerMap = hm.map; headerCount = hm.count; break; }
    }
    const startIdx = headerIdx >= 0 ? headerIdx + 1 : 0;
    if (headerIdx < 0) warnings.push('没有认出表头，按「课程名、星期、开始时间、结束时间、地点、周次、教师」的列顺序读取；如不对，请补一行表头。');
    for (let i = startIdx; i < records.length; i += 1) {
      const cells = records[i].map(clean);
      if (!cells.some(Boolean)) continue;
      const ref = '第 ' + (i + 1) + ' 行';
      const raw = cells.join(' | ');
      let fields;
      if (headerIdx >= 0) {
        fields = {};
        Object.keys(headerMap).forEach((field) => {
          fields[field] = cells[headerMap[field]] || '';
        });
        if (!fields.course && headerCount < 2) continue;
      } else {
        fields = {
          course: cells[0] || '',
          weekday: cells[1] || '',
          startTime: cells[2] || '',
          endTime: cells[3] || '',
          location: cells[4] || '',
          weeksText: cells[5] || '',
          teacher: cells[6] || '',
        };
      }
      // 表头里没有课程名但有别的字段，仍保留成需补全的行
      if (!fields.course && !fields.weekday && !fields.startTime && !fields.endTime && !fields.timeText) continue;
      rows.push(makeDraftRow(fields, 'csv', ref, raw));
    }
    if (!rows.length) warnings.push('没有读到课程行。');
    return finalizeDraft({ kind: 'csv', label: o.label || 'CSV' }, rows, { warnings });
  }

  /* ── JSON ─────────────────────────────────────────────── */

  function fromJson(text, opts) {
    const o = opts || {};
    let data;
    try { data = JSON.parse(str(text)); }
    catch (e) { throw new Error('JSON 格式不正确'); }
    let list;
    let semesterRaw = null;
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.courses)) { list = data.courses; semesterRaw = data.semester; }
    else if (data && Array.isArray(data.课程)) { list = data.课程; semesterRaw = data.semester; }
    else throw new Error('JSON 需要是课程数组，或包含 courses 数组');
    const warnings = [];
    let semester = null;
    if (semesterRaw) {
      const sem = normalizeSemester(semesterRaw);
      if (sem.ok) semester = sem.semester;
      else warnings.push('文件里的学期信息没采用：' + sem.errors.join('；'));
    }
    const rows = [];
    list.forEach((row, i) => {
      const obj = row && typeof row === 'object' ? row : {};
      let weeksVal;
      if (obj.weeks !== undefined) weeksVal = obj.weeks;
      else if (obj.weeksText !== undefined) weeksVal = obj.weeksText;
      else weeksVal = value(obj, ['周次', '周数', '上课周次', '上课周']);
      rows.push(makeDraftRow({
        course: value(obj, COURSE_KEYS),
        weekday: value(obj, WEEKDAY_KEYS),
        startTime: value(obj, START_KEYS),
        endTime: value(obj, END_KEYS),
        timeText: value(obj, TIME_KEYS),
        location: value(obj, LOCATION_KEYS),
        teacher: value(obj, TEACHER_KEYS),
        weeksText: Array.isArray(weeksVal) ? '' : weeksVal,
        weeks: Array.isArray(weeksVal) ? weeksVal : undefined,
      }, 'json', '第 ' + (i + 1) + ' 条', JSON.stringify(row)));
    });
    if (!rows.length) warnings.push('JSON 里没有课程。');
    return finalizeDraft({ kind: 'json', label: o.label || 'JSON' }, rows, { warnings, semester });
  }

  /* ── ICS ──────────────────────────────────────────────── */

  function unfoldIcs(text) {
    const out = [];
    str(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).forEach((line) => {
      if (/^[ \t]/.test(line) && out.length) out[out.length - 1] += line.slice(1);
      else out.push(line);
    });
    return out;
  }

  function parseIcsProp(line, lineNo) {
    const idx = line.indexOf(':');
    if (idx < 0) return null;
    const head = line.slice(0, idx);
    const rawValue = line.slice(idx + 1);
    const parts = head.split(';');
    const name = parts.shift().toUpperCase();
    const params = {};
    parts.forEach((p) => {
      const eq = p.indexOf('=');
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    });
    return { name, params, value: rawValue, lineNo };
  }

  function parseIcsDate(prop) {
    if (!prop) return null;
    const v = clean(prop.value).replace(/[-]/g, '');
    const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const date = new Date(y, mo - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
    if (m[4] == null) {
      return { y, mo, d, allDay: true, dayNum: Math.floor(Date.UTC(y, mo - 1, d) / 86400000), dow: date.getDay() || 7 };
    }
    let h = Number(m[4]);
    let mi = Number(m[5]);
    const sec = Number(m[6] || 0);
    if (h > 23 || mi > 59 || sec > 59) return null;
    if (m[7] === 'Z') {
      const utc = new Date(Date.UTC(y, mo - 1, d, h, mi, sec));
      const ly = utc.getFullYear();
      const lmo = utc.getMonth() + 1;
      const ld = utc.getDate();
      const local = new Date(ly, lmo - 1, ld);
      return {
        y: ly, mo: lmo, d: ld, h: utc.getHours(), mi: utc.getMinutes(), allDay: false,
        dayNum: Math.floor(Date.UTC(ly, lmo - 1, ld) / 86400000),
        dow: local.getDay() || 7,
        fromZ: true,
      };
    }
    return {
      y, mo, d, h, mi, allDay: false,
      dayNum: Math.floor(Date.UTC(y, mo - 1, d) / 86400000),
      dow: date.getDay() || 7,
    };
  }

  function parseIsoDuration(value) {
    const m = clean(value).match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
    if (!m) return null;
    const sign = m[1] === '-' ? -1 : 1;
    const mins = sign * ((Number(m[2] || 0) * 7 * 24 * 60) + (Number(m[3] || 0) * 24 * 60) + (Number(m[4] || 0) * 60) + Number(m[5] || 0) + Math.round(Number(m[6] || 0) / 60));
    return mins;
  }

  function parseRRule(value) {
    const out = {};
    str(value).split(';').forEach((part) => {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim().toUpperCase()] = part.slice(i + 1).trim();
    });
    return out;
  }

  const ICS_DAY = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

  function icsText(value) {
    return str(value).replace(/\\([nN,;\\])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));
  }

  function collectIcsEvents(text) {
    const lines = unfoldIcs(text);
    const events = [];
    let cur = null;
    let alarm = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^BEGIN:VEVENT\b/i.test(line)) { cur = { props: {}, exdates: [], line: i + 1 }; alarm = 0; continue; }
      if (/^END:VEVENT\b/i.test(line)) { if (cur) events.push(cur); cur = null; alarm = 0; continue; }
      if (!cur) continue;
      if (/^BEGIN:VALARM\b/i.test(line)) { alarm += 1; continue; }
      if (/^END:VALARM\b/i.test(line)) { alarm = Math.max(0, alarm - 1); continue; }
      if (alarm) continue;
      const p = parseIcsProp(line, i + 1);
      if (!p) continue;
      if (p.name === 'EXDATE') cur.exdates.push(p);
      else cur.props[p.name] = p;
    }
    return events;
  }

  function fromIcs(text, opts) {
    const o = opts || {};
    const events = collectIcsEvents(text);
    const rows = [];
    const warnings = [];
    let semester = null;
    if (o.semester) {
      const sem = normalizeSemester(o.semester);
      if (sem.ok) semester = sem.semester;
    }
    const semStart = semester ? parseIsoDate(semester.startDate) : null;
    const semEndDay = semStart ? semStart.dayNum + semester.totalWeeks * 7 - 1 : null;
    let tzWarned = false;
    let unsupportedWarned = false;
    let noSemesterWarned = false;
    let cancelled = 0;
    let skippedOutside = 0;

    const weekNote = '还没有设置学期：ICS 里的周次/排除日期没法换算成周次';
    const noSemNote = () => {
      if (!noSemesterWarned && !semester) { noSemesterWarned = true; warnings.push(weekNote + '，重复规律先按每周处理；设置学期后再导入可得到周次。'); }
    };

    events.forEach((ev, ei) => {
      const p = ev.props;
      if (p.STATUS && clean(p.STATUS.value).toUpperCase() === 'CANCELLED') { cancelled += 1; return; }
      const summary = clean(icsText(p.SUMMARY ? p.SUMMARY.value : '')) || '（未命名日程）';
      const location = clean(icsText(p.LOCATION ? p.LOCATION.value : ''));
      const description = icsText(p.DESCRIPTION ? p.DESCRIPTION.value : '');
      let teacher = '';
      const tm = description.match(/(?:任课教师|任课老师|教师|老师)\s*[:：]\s*([^\n;；,，]+)/);
      if (tm) teacher = clean(tm[1]);
      const start = parseIcsDate(p.DTSTART);
      const end = parseIcsDate(p.DTEND);
      if (start && !start.fromZ && p.DTSTART && p.DTSTART.params.TZID && !tzWarned) {
        tzWarned = true;
        warnings.push('ICS 时间带时区标记，按原本的钟点读取（不换算时区）；跨时区核对时请留意。');
      }
      const ref = '日程 ' + (ei + 1) + '（' + (p.UID ? clean(icsText(p.UID.value)).slice(0, 24) : '无 UID') + '）';
      const raw = (summary + (location ? ' @ ' + location : '') + (p.RRULE ? ' · RRULE:' + p.RRULE.value : '')).slice(0, 240);
      if (!start) {
        rows.push(draftRowFromInput({
          course: summary, weekday: '', startTime: '', endTime: '', location, teacher, weeksText: '',
        }, 'ics', ref, raw, '这个日程的开始日期读不出来'));
        return;
      }
      if (start.allDay) {
        rows.push(draftRowFromInput({
          course: summary, weekday: String(start.dow), startTime: '', endTime: '', location, teacher, weeksText: '',
        }, 'ics', ref, raw, '全天日程，没有上课时间'));
        return;
      }
      const startTime = pad2(start.h) + ':' + pad2(start.mi);
      let endTime = '';
      let endNote = '';
      if (end && !end.allDay) endTime = pad2(end.h) + ':' + pad2(end.mi);
      else if (p.DURATION) {
        const mins = parseIsoDuration(p.DURATION.value);
        if (mins != null && mins > 0) {
          const total = start.h * 60 + start.mi + mins;
          endTime = pad2(Math.floor(total / 60)) + ':' + pad2(total % 60);
        }
      }
      if (!endTime) endNote = '这个日程没有结束时间（DTEND / DURATION）';
      const weekdayOfStart = start.dow;
      const rrule = p.RRULE ? parseRRule(p.RRULE.value) : null;

      const exdateDays = new Set();
      ev.exdates.forEach((prop) => {
        clean(prop.value).split(',').forEach((part) => {
          const d = parseIcsDate({ value: clean(part), params: prop.params });
          if (d) exdateDays.add(d.dayNum);
        });
      });

      const singleRow = (weeks) => {
        rows.push(draftRowFromInput({
          course: summary,
          weekday: String(weekdayOfStart),
          startTime,
          endTime,
          location,
          teacher,
          weeksText: weeks ? formatWeeks(weeks) : '',
        }, 'ics', ref, raw, endNote));
      };

      if (!rrule) {
        if (semester) {
          const wk = weekIndexForDate(start.dayNum, semester);
          if (wk == null) { skippedOutside += 1; return; }
          singleRow([wk]);
        } else singleRow(null);
        return;
      }

      const freq = str(rrule.FREQ).toUpperCase();
      if (freq !== 'WEEKLY') {
        if (!unsupportedWarned) { unsupportedWarned = true; warnings.push('只处理每周重复（FREQ=WEEKLY）；其他重复节奏的日程只按首次时间取一条。'); }
        if (semester) {
          const wk = weekIndexForDate(start.dayNum, semester);
          if (wk != null) singleRow([wk]);
          else skippedOutside += 1;
        } else singleRow(null);
        return;
      }

      const interval = Math.max(1, Number(rrule.INTERVAL || 1) || 1);
      const byday = [];
      if (rrule.BYDAY) {
        clean(rrule.BYDAY).split(',').forEach((code) => {
          const c = code.trim().toUpperCase();
          const d = ICS_DAY[c.slice(-2)];
          if (d && !byday.includes(d)) byday.push(d);
        });
      }
      if (!byday.length) byday.push(weekdayOfStart);
      const count = rrule.COUNT ? Math.max(0, Number(rrule.COUNT) || 0) : null;
      const until = rrule.UNTIL ? parseIcsDate({ value: clean(rrule.UNTIL), params: {} }) : null;
      const hasLimit = count != null || !!until || interval > 1 || exdateDays.size > 0 || (rrule.BYDAY && byday.length > 1);

      if (!semester) {
        if (hasLimit) noSemNote();
        byday.forEach((d) => {
          rows.push(draftRowFromInput({
            course: summary, weekday: String(d), startTime, endTime, location, teacher, weeksText: '',
          }, 'ics', ref + ' · 周' + DAY_NAMES[d - 1], raw, endNote));
        });
        return;
      }

      const dtstartDay = start.dayNum;
      const week0 = dtstartDay - (weekdayOfStart - 1);
      const untilDay = until ? until.dayNum : semEndDay;
      const windowEnd = Math.min(untilDay, semEndDay);
      let cursor = Math.max(dtstartDay, semStart.dayNum);
      if (dtstartDay < semStart.dayNum - 366) {
        // 开始日期比学期早一年以上：只算学期内的匹配，不追溯 COUNT 之前的次数
        cursor = semStart.dayNum;
      }
      const perDay = new Map();
      let seenCount = 0;
      for (let day = cursor; day <= windowEnd; day += 1) {
        const diff = day - dtstartDay;
        if (diff < 0) continue;
        const weekOffset = Math.floor((day - week0) / 7);
        if (weekOffset < 0 || weekOffset % interval !== 0) continue;
        const dow = ((day + 3) % 7) + 1; // 1970-01-01 是周四（4）：(day+3)%7 得到 1=周一…7=周日
        if (!byday.includes(dow)) continue;
        if (untilDay != null && day > untilDay) break;
        seenCount += 1;
        if (count != null && seenCount > count) break;
        if (exdateDays.has(day)) continue;
        const wk = weekIndexForDate(day, semester);
        if (wk == null) continue;
        if (!perDay.has(dow)) perDay.set(dow, new Set());
        perDay.get(dow).add(wk);
      }
      let made = 0;
      const ordered = byday.slice().sort((a, b) => a - b);
      ordered.forEach((d) => {
        const set = perDay.get(d);
        if (!set || !set.size) return;
        rows.push(makeDraftRow({
          course: summary,
          weekday: d,
          startTime,
          endTime,
          location,
          teacher,
          weeks: Array.from(set).sort((a, b) => a - b),
        }, 'ics', ref + ' · 周' + DAY_NAMES[d - 1], raw));
        if (endNote) rows[rows.length - 1].note = endNote;
        made += 1;
      });
      if (!made) skippedOutside += 1;
    });

    if (cancelled) warnings.push('已跳过 ' + cancelled + ' 个已取消（CANCELLED）的日程。');
    if (skippedOutside) warnings.push('有 ' + skippedOutside + ' 个日程不在学期内或没有可用的周次，已跳过。');
    if (!rows.length && !warnings.length) warnings.push('这个 ICS 里没有读到日程。');
    if (!events.length) warnings.push('这不是日历文件（没有 VEVENT）。');
    return finalizeDraft({ kind: 'ics', label: o.label || 'ICS 日历' }, rows, { warnings });
  }

  /* ── HTML 表格 / 网页文本 ─────────────────────────────── */

  function decodeEntities(text) {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…', ensp: ' ', emsp: ' ', copy: '©' };
    return str(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
      if (code[0] === '#') {
        const n = code[1] && /x/i.test(code[1]) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        if (Number.isFinite(n) && n > 0 && n < 0x110000) {
          try { return String.fromCodePoint(n); } catch (e) { return m; }
        }
      }
      const v = named[code.toLowerCase()];
      return v == null ? m : v;
    });
  }

  function htmlFragmentText(fragment) {
    const withBreaks = str(fragment)
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|table|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    return decodeEntities(withBreaks)
      .replace(/\u00a0/g, ' ')
      .split(/\n+/)
      .map((l) => clean(l))
      .filter(Boolean)
      .join('\n');
  }

  function extractHtmlTables(html) {
    const tables = [];
    const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    let m;
    while ((m = tableRe.exec(str(html)))) {
      const rows = [];
      let spanned = false;
      const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let rm;
      while ((rm = trRe.exec(m[1]))) {
        const cells = [];
        const cellRe = /<(t[hd])\b([^>]*)>([\s\S]*?)<\/\1>/gi;
        let cm;
        while ((cm = cellRe.exec(rm[1]))) {
          const attrs = cm[2];
          const cs = attrs.match(/\bcolspan\s*=\s*["']?(\d+)/i);
          const rs = attrs.match(/\browspan\s*=\s*["']?(\d+)/i);
          const colspan = Math.max(1, Math.min(20, Number(cs ? cs[1] : 1) || 1));
          const rowspan = Math.max(1, Math.min(40, Number(rs ? rs[1] : 1) || 1));
          if (colspan > 1 || rowspan > 1) spanned = true;
          cells.push({ text: htmlFragmentText(cm[3]), colspan, rowspan });
        }
        if (cells.length) rows.push(cells);
      }
      if (rows.length) tables.push({ rows, spanned });
    }
    return tables;
  }

  function cellGrid(rows) {
    return rows.map((row) => {
      const out = [];
      row.forEach((c) => {
        out.push(c.text);
        for (let k = 1; k < c.colspan; k += 1) out.push('');
      });
      return out;
    });
  }

  function parseCellChunk(text, markers) {
    let chunk = clean(text);
    const tr = timeRangeIn(chunk);
    if (tr) chunk = chunk.replace(tr.text, ' ');
    const pr = periodsTimeRange(markers || []);
    const startTime = tr ? tr.startTime : pr.startTime;
    const endTime = tr ? tr.endTime : pr.endTime;
    const wk = weekTokensOf(chunk);
    chunk = wk.text;
    let teacher = '';
    let tm = chunk.match(/(?:任课教师|任课老师|教师|老师)\s*[:：]\s*([^\s,，;；|]+)/);
    if (tm) { teacher = clean(tm[1]); chunk = chunk.replace(tm[0], ' '); }
    else {
      tm = chunk.match(/([\u4e00-\u9fa5·]{1,8})\s*(副教授|教授|讲师|助教|老师)/);
      if (tm) { teacher = clean(tm[0]); chunk = chunk.replace(tm[0], ' '); }
    }
    let location = '';
    const lm = chunk.match(/(?:上课地点|地点|教室|room)\s*[:：]\s*([^\s,，;；|]+)/i);
    if (lm) { location = clean(lm[1]); chunk = chunk.replace(lm[0], ' '); }
    if (!location) {
      const am = chunk.match(/@\s*([^\s,，;；|]+)/);
      if (am) { location = clean(am[1]); chunk = chunk.replace(am[0], ' '); }
    }
    if (!location) {
      const tokens = clean(chunk).split(/\s+/).filter(Boolean);
      for (let i = tokens.length - 1; i >= 0; i -= 1) {
        const cand = tokens[i].replace(/^[,，.。;；:：]+|[,，.。;；:：]+$/g, '');
        if (!looksRoom(cand)) continue;
        location = cand;
        tokens.splice(i, 1);
        chunk = tokens.join(' ');
        break;
      }
    }
    let course = cleanCourse(chunk);
    course = course.replace(/^[、,，;；:：|\-—–\s]+|[、,，;；:：|\-—–\s]+$/g, '').trim();
    const weeksText = wk.tokens.join(',');
    const empty = !course && !location && !teacher && !weeksText && !startTime && !endTime;
    let note = '';
    if (!tr && pr.text) {
      note = pr.mapped ? '没写钟点，按默认作息补成 ' + startTime + '-' + endTime : '只写了节次（' + pr.text + '），没对上默认作息时间';
    }
    return { empty, course, location, teacher, weeksText, startTime, endTime, periodText: pr.text, note };
  }

  function parseCellContents(text) {
    const raw = clean(nfkc(str(text)).replace(/\u00a0/g, ' '));
    if (!raw) return [];
    const marks = periodMatches(raw);
    if (!marks.length) {
      const one = parseCellChunk(raw, []);
      return one.empty ? [] : [one];
    }
    const parts = [];
    const prefix = clean(raw.slice(0, marks[0].index));
    if (prefix) {
      // 节次在课程后面（图片课表常见）：按“一段文字 + 它后面的节次”切。
      let prev = 0;
      marks.forEach((m) => {
        const seg = clean(raw.slice(prev, m.index));
        if (seg) parts.push({ text: seg, marks: [] });
        if (parts.length) parts[parts.length - 1].marks.push(m);
        prev = m.end;
      });
      const tail = clean(raw.slice(prev));
      if (tail && parts.length) parts[parts.length - 1].text = clean(parts[parts.length - 1].text + ' ' + tail);
    } else {
      // 节次在课程前面：每个节次开启一门课。
      marks.forEach((m, i) => {
        const until = i + 1 < marks.length ? marks[i + 1].index : raw.length;
        parts.push({ text: clean(raw.slice(m.end, until)), marks: [m] });
      });
    }
    const out = [];
    parts.forEach((part) => {
      const one = parseCellChunk(part.text, part.marks);
      if (!one.empty) out.push(one);
    });
    return out;
  }

  function parseCellContent(text) {
    const list = parseCellContents(text);
    if (!list.length) return { empty: true };
    const first = list[0];
    return {
      empty: false,
      course: first.course,
      location: first.location,
      teacher: first.teacher,
      weeksText: first.weeksText,
      startTime: first.startTime,
      endTime: first.endTime,
      note: first.note,
    };
  }

  function parseHtmlGridTable(grid, tableNo, origin, label, warnings) {
    const rows = [];
    const refBase = '表格 ' + tableNo + ' · ';
    let headerIdx = -1;
    const dayCols = [];
    for (let r = 0; r < Math.min(3, grid.length); r += 1) {
      const cols = [];
      grid[r].forEach((c, ci) => { const d = dayOf(c); if (d) cols.push({ ci, day: d }); });
      if (cols.length >= 2 && cols.length > dayCols.length) { headerIdx = r; dayCols.length = 0; cols.forEach((x) => dayCols.push(x)); }
    }
    if (headerIdx < 0 || !dayCols.length) return null;
    const dayColSet = new Set(dayCols.map((x) => x.ci));
    for (let r = headerIdx + 1; r < grid.length; r += 1) {
      const cells = grid[r];
      if (!cells.some(Boolean)) continue;
      let time = null;
      let rowPeriod = null;
      let rowWeekText = '';
      for (let ci = 0; ci < cells.length; ci += 1) {
        if (dayColSet.has(ci)) continue;
        const c = cells[ci];
        if (!c) continue;
        if (!time) {
          const tr = timeRangeIn(c);
          if (tr) { time = tr; continue; }
        }
        if (!rowPeriod) {
          const pms = periodMatches(c);
          if (pms.length && !clean(periodStrip(c))) {
            const pp = periodsTimeRange(pms);
            if (pp.mapped) rowPeriod = pp;
          }
        }
        const wk = weekTokensOf(c);
        if (wk.tokens.length && !rowWeekText) rowWeekText = wk.tokens.join(',');
      }
      // 逐日单元格：一格可能有多门课
      dayCols.forEach((dc) => {
        const cellText = cells[dc.ci] || '';
        if (!cellText) return;
        const parsedList = parseCellContents(cellText);
        parsedList.forEach((parsed, pi) => {
          const weeksText = parsed.weeksText || rowWeekText;
          let start = parsed.startTime || '';
          let end = parsed.endTime || '';
          if (!start && time) start = time.startTime;
          if (!end && time) end = time.endTime;
          if ((!start || !end) && rowPeriod) { start = rowPeriod.startTime; end = rowPeriod.endTime; }
          let note = parsed.note || '';
          if ((!start || !end) && !note) {
            note = rowPeriod ? '只写了节次，没对上默认作息时间' : (!time ? '这一行没认出上课时间' : '');
          }
          rows.push(makeDraftRow({
            course: parsed.course,
            weekday: dc.day,
            startTime: start,
            endTime: end,
            location: parsed.location || '',
            teacher: parsed.teacher || '',
            weeksText,
            note,
          }, origin, refBase + '第 ' + (r + 1) + ' 行 · 周' + DAY_NAMES[dc.day - 1] + (parsedList.length > 1 ? ' · 第 ' + (pi + 1) + ' 门' : ''), cells.filter(Boolean).join(' | ')));
        });
      });
    }
    if (!rows.length) warnings.push('表格 ' + tableNo + ' 看起来是星期网格，但没有读到课程单元格。');
    return rows;
  }

  function parseHtmlListTable(grid, tableNo, origin, warnings) {
    for (let r = 0; r < Math.min(3, grid.length); r += 1) {
      const hm = headerMapOf(grid[r]);
      if (hm.count < 2) continue;
      const rows = [];
      const refBase = '表格 ' + tableNo + ' · 第 ';
      for (let i = r + 1; i < grid.length; i += 1) {
        const cells = grid[i];
        if (!cells.some(Boolean)) continue;
        const anotherHeader = headerMapOf(cells).count >= 2;
        if (anotherHeader) continue;
        const fields = {};
        Object.keys(hm.map).forEach((field) => { fields[field] = cells[hm.map[field]] || ''; });
        if (!fields.course && !fields.weekday && !fields.startTime && !fields.endTime && !fields.timeText) continue;
        rows.push(makeDraftRow(fields, origin, refBase + (i + 1) + ' 行', cells.filter(Boolean).join(' | ')));
      }
      return rows;
    }
    return null;
  }

  function fromHtml(html, opts) {
    const o = opts || {};
    const origin = o.origin || 'html';
    const kind = o.kind || 'html';
    const sourceLabel = o.label || '网页表格';
    const tables = extractHtmlTables(html);
    const rows = [];
    const warnings = [];
    let hadSpan = false;
    tables.forEach((table, ti) => {
      if (table.spanned) hadSpan = true;
      const grid = cellGrid(table.rows);
      const list = parseHtmlListTable(grid, ti + 1, origin, warnings);
      if (list) { rows.push.apply(rows, list); return; }
      const gridRows = parseHtmlGridTable(grid, ti + 1, origin, sourceLabel, warnings);
      if (gridRows && gridRows.length) { rows.push.apply(rows, gridRows); return; }
      // 没有认出表头：把每行当成一行文本试一下（例：高等数学 周二 08:00-09:40 A101）
      grid.forEach((cells, ri) => {
        const line = cells.filter(Boolean).join('  ');
        if (!line) return;
        const produced = parseTextLine(line, origin, '表格 ' + (ti + 1) + ' · 第 ' + (ri + 1) + ' 行', cells.filter(Boolean).join(' | '));
        if (produced && produced.length) rows.push.apply(rows, produced);
      });
    });
    if (hadSpan) warnings.push('表格里有合并单元格（colspan/rowspan），课程或时间可能需要手动核对。');
    if (!rows.length) {
      const visible = htmlFragmentText(html);
      const fallback = fromText(visible, { origin, label: sourceLabel });
      if (warnings.length) fallback.warnings = warnings.concat(fallback.warnings);
      return fallback;
    }
    return finalizeDraft({ kind, label: sourceLabel }, rows, { warnings });
  }

  function htmlCellEscape(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\r?\n/g, '<br>');
  }

  /** .xlsx 的工作表矩阵转成 HTML 表格，复用 fromHtml 的表头/网格两种读法 */
  function fromXlsx(sheets, opts) {
    const o = opts || {};
    const list = Array.isArray(sheets) ? sheets : [];
    const label = o.label || 'Excel 工作簿';
    const html = list
      .filter((s) => s && Array.isArray(s.rows) && s.rows.length)
      .map((s) => '<table><tbody>' + s.rows.map((row) => '<tr>' + (row || []).map((c) => '<td>' + htmlCellEscape(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>')
      .join('\n');
    const d = fromHtml(html, { label, origin: 'xlsx', kind: 'xlsx' });
    if (list.length > 1 && list.some((s) => s && s.rows && s.rows.length)) {
      d.warnings.unshift('Excel 里读到 ' + list.length + ' 个工作表，已按顺序逐个解析；如果别的表里也有课程，请核对是否重复或漏读。');
    }
    if (d.source) d.source.kind = 'xlsx';
    return d;
  }

  /* ── 图片 OCR：先按文字行，再尽力按「星期列 × 时间行」拼格子 ── */

  function medianNum(list) {
    const xs = list.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    if (!xs.length) return 0;
    const mid = xs.length >> 1;
    return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  }

  function ocrCenterX(w) { return (w.x0 + w.x1) / 2; }
  function ocrCenterY(w) { return (w.y0 + w.y1) / 2; }

  function ocrLinesFromWords(words) {
    const ws = (Array.isArray(words) ? words : [])
      .filter((w) => w && w.text && [w.x0, w.y0, w.x1, w.y1].every((n) => Number.isFinite(Number(n))))
      .map((w) => ({
        text: String(w.text).trim(),
        x0: Number(w.x0), y0: Number(w.y0), x1: Number(w.x1), y1: Number(w.y1),
      }))
      .filter((w) => w.text && w.x1 > w.x0 && w.y1 > w.y0)
      .sort((a, b) => ocrCenterY(a) - ocrCenterY(b) || a.x0 - b.x0);
    const lines = [];
    ws.forEach((w) => {
      const cy = ocrCenterY(w);
      const h = w.y1 - w.y0;
      let line = null;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const l = lines[i];
        if (Math.abs(l.cy - cy) <= Math.max(4, Math.min(l.h, h) * 0.55)) { line = l; break; }
        if (l.cy < cy - h * 2) break;
      }
      if (!line) {
        line = { words: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, cy, h };
        lines.push(line);
      }
      line.words.push(w);
      line.x0 = Math.min(line.x0, w.x0);
      line.y0 = Math.min(line.y0, w.y0);
      line.x1 = Math.max(line.x1, w.x1);
      line.y1 = Math.max(line.y1, w.y1);
      line.cy = (line.y0 + line.y1) / 2;
      line.h = Math.max(line.h, h);
    });
    lines.forEach((line) => {
      line.words.sort((a, b) => a.x0 - b.x0);
      line.text = line.words.map((w) => w.text).join('');
      line.cx = (line.x0 + line.x1) / 2;
    });
    return lines.sort((a, b) => a.cy - b.cy);
  }

  function ocrDayColumns(line) {
    const found = new Map();
    const text = line.text;
    const positions = [];
    line.words.forEach((w) => {
      for (let i = 0; i < w.text.length; i += 1) positions.push({ w, off: i });
    });
    const add = (day, start, end) => {
      if (!day || found.has(day) || start < 0 || end >= positions.length) return;
      const a = positions[start];
      const b = positions[end];
      const x0 = a.w.x0 + ((a.w.x1 - a.w.x0) * a.off) / Math.max(1, a.w.text.length);
      const x1 = b.w.x0 + ((b.w.x1 - b.w.x0) * (b.off + 1)) / Math.max(1, b.w.text.length);
      found.set(day, { day, x0, x1, y0: line.y0, y1: line.y1, cx: (x0 + x1) / 2 });
    };
    const re = /(?:星期|礼拜|周)\s*([一二三四五六日天1-7])/g;
    let m;
    while ((m = re.exec(text))) add(dayOf(m[1]), m.index, m.index + m[0].length - 1);
    if (!found.size) {
      line.words.forEach((w) => {
        if (w.text.length !== 1 || !/^[一二三四五六日天1-7]$/.test(w.text)) return;
        const d = dayOf(w.text);
        if (d && !found.has(d)) found.set(d, { day: d, x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1, cx: ocrCenterX(w) });
      });
    }
    return Array.from(found.values()).sort((a, b) => a.cx - b.cx);
  }

  function ocrJoinCellLine(words) {
    return words.map((w) => w.text).join(' ')
      .replace(/([\u4e00-\u9fa5])[ \t]+(?=[\u4e00-\u9fa5])/g, '$1')
      .replace(/([A-Za-z0-9])[ \t]+(?=[A-Za-z0-9])/g, '$1');
  }

  function ocrCellText(words) {
    const ws = words.slice().sort((a, b) => ocrCenterY(a) - ocrCenterY(b) || a.x0 - b.x0);
    const groups = [];
    ws.forEach((w) => {
      const cy = ocrCenterY(w);
      const h = w.y1 - w.y0;
      let g = groups.length ? groups[groups.length - 1] : null;
      if (g && Math.abs(g.cy - cy) <= Math.max(4, Math.min(g.h, h) * 0.55)) {
        g.words.push(w);
        g.cy = (g.cy + cy) / 2;
        g.h = Math.max(g.h, h);
      } else {
        groups.push({ cy, h, words: [w] });
      }
    });
    return groups.map((g) => ocrJoinCellLine(g.words.sort((a, b) => a.x0 - b.x0))).filter(Boolean).join('\n');
  }

  function ocrRowLabels(lines, leftBound, headerCy) {
    const atoms = [];
    const periodAtoms = [];
    lines.forEach((line) => {
      if (line.cy <= headerCy) return;
      const leftWords = line.words.filter((w) => ocrCenterX(w) < leftBound);
      if (!leftWords.length) return;
      const text = leftWords.map((w) => w.text).join('').replace(/\s+/g, ' ');
      const cy = (Math.min.apply(null, leftWords.map((w) => w.y0)) + Math.max.apply(null, leftWords.map((w) => w.y1))) / 2;
      const tr = timeRangeIn(text);
      if (tr) {
        atoms.push({ y: cy, times: [tr.startTime, tr.endTime] });
        return;
      }
      const times = (text.match(/\d{1,2}\s*:\s*\d{2}/g) || [])
        .map((t) => validTime(t.replace(/\s+/g, '')))
        .filter(Boolean);
      if (times.length === 1 || times.length === 2) {
        atoms.push({ y: cy, times });
        return;
      }
      const pms = periodMatches(text);
      pms.forEach((pm) => periodAtoms.push({ y: cy, periodText: pm.text }));
    });
    atoms.sort((a, b) => a.y - b.y);
    const rows = [];
    const heights = lines.filter((l) => l.cy > headerCy && ocrCenterY(l) < leftBound).map((l) => l.h).filter((n) => n > 0);
    const gap = Math.max(36, medianNum(heights) * 2.6);
    for (let i = 0; i < atoms.length; i += 1) {
      const a = atoms[i];
      if (a.times.length === 2) {
        if (minutes(a.times[1]) > minutes(a.times[0])) rows.push({ y: a.y, startTime: a.times[0], endTime: a.times[1] });
        continue;
      }
      const b = atoms[i + 1];
      if (b && b.times.length === 1 && Math.abs(b.y - a.y) <= gap) {
        const order = minutes(a.times[0]) <= minutes(b.times[0]) ? [a.times[0], b.times[0]] : [b.times[0], a.times[0]];
        if (minutes(order[1]) > minutes(order[0])) rows.push({ y: (a.y + b.y) / 2, startTime: order[0], endTime: order[1] });
        i += 1;
      }
    }
    if (!rows.length && periodAtoms.length) {
      return periodAtoms.sort((a, b) => a.y - b.y).map((a) => {
        const info = periodAt(a.periodText);
        const mapped = !!(info && info.mapped);
        return {
          y: a.y,
          startTime: mapped ? info.startTime : '',
          endTime: mapped ? info.endTime : '',
          periodText: a.periodText,
          fromPeriod: true,
          periodMapped: mapped,
        };
      });
    }
    return rows.sort((a, b) => a.y - b.y);
  }

  function ocrLooseRows(lines, columns, header) {
    const flat = [];
    const heights = [];
    lines.forEach((line) => line.words.forEach((w) => {
      flat.push(w);
      const h = w.y1 - w.y0;
      if (h > 0) heights.push(h);
    }));
    const gap = Math.max(24, medianNum(heights) * 2.4);
    const out = [];
    columns.forEach((col) => {
      const words = flat
        .filter((w) => {
          const cx = ocrCenterX(w);
          const cy = ocrCenterY(w);
          return cx >= col.left && cx < col.right && cy > header.y1 + 2;
        })
        .sort((a, b) => ocrCenterY(a) - ocrCenterY(b) || a.x0 - b.x0);
      const clusters = [];
      words.forEach((w) => {
        const last = clusters[clusters.length - 1];
        if (last && w.y0 - last.bottom <= gap) {
          last.words.push(w);
          last.bottom = Math.max(last.bottom, w.y1);
        } else {
          clusters.push({ words: [w], bottom: w.y1 });
        }
      });
      clusters.forEach((cluster) => {
        const text = ocrCellText(cluster.words);
        const list = parseCellContents(text);
        list.forEach((parsed, pi) => {
          const start = parsed.startTime || '';
          const end = parsed.endTime || '';
          const when = start && end ? start + '-' + end : '时间未读出';
          out.push(makeDraftRow({
            course: parsed.course,
            weekday: col.day,
            startTime: start,
            endTime: end,
            location: parsed.location || '',
            teacher: parsed.teacher || '',
            weeksText: parsed.weeksText || '',
            note: parsed.note || (start && end ? '' : '这一格没读出具体上课时间，请补上'),
          }, 'image', '图片网格 · 周' + DAY_NAMES[col.day - 1] + ' · ' + when + (list.length > 1 ? ' · 第 ' + (pi + 1) + ' 门' : ''), text));
        });
      });
    });
    return out;
  }

  function fromOcrGrid(ocr) {
    const o = ocr || {};
    const lines = ocrLinesFromWords(o.words);
    const warnings = [];
    const height = Number(o.height) || 0;
    const width = Number(o.width) || 0;
    if (!lines.length) return { rows: [], warnings };
    let header = null;
    let known = [];
    lines.slice(0, 8).forEach((line) => {
      if (height && line.cy > height * 0.5) return;
      const cols = ocrDayColumns(line);
      if (cols.length >= 2 && cols.length > known.length) { header = line; known = cols; }
    });
    if (!header || !known.length) return { rows: [], warnings };
    // 识别表头：按已知列推算相邻星期的间距，再补齐中间漏读的星期列。
    const pairs = [];
    for (let i = 0; i < known.length; i += 1) {
      for (let j = i + 1; j < known.length; j += 1) {
        if (known[j].day > known[i].day && known[j].cx > known[i].cx) pairs.push((known[j].cx - known[i].cx) / (known[j].day - known[i].day));
      }
    }
    const unit = medianNum(pairs) || (width ? width / 8 : 80);
    const byDay = new Map(known.map((c) => [c.day, c]));
    const days = [];
    for (let d = 1; d <= 7; d += 1) {
      if (byDay.has(d)) { days.push(byDay.get(d)); continue; }
      // 仅补在已知星期之间：没有表头的一侧无法可靠外推。
      const lower = known.filter((c) => c.day < d).sort((a, b) => b.day - a.day)[0];
      const upper = known.filter((c) => c.day > d).sort((a, b) => a.day - b.day)[0];
      if (!lower || !upper) continue;
      const cx = lower.cx + unit * (d - lower.day);
      if (cx > lower.cx && cx < upper.cx) days.push({ day: d, cx, x0: cx - unit / 2, x1: cx + unit / 2, inferred: true });
    }
    days.sort((a, b) => a.cx - b.cx);
    const columns = days.map((c, i) => {
      const left = i === 0 ? c.cx - unit / 2 : (c.cx + days[i - 1].cx) / 2;
      const right = i === days.length - 1 ? c.cx + unit / 2 : (c.cx + days[i + 1].cx) / 2;
      return { day: c.day, left, right, cx: c.cx, inferred: !!c.inferred };
    });
    if (known.length < 5) warnings.push('图片表头只认出 ' + known.length + ' 个星期；中间的列已按间隔补齐，仍可能有列漏读。');
    const missing = columns.filter((c) => c.inferred).length;
    if (missing) warnings.push('有 ' + missing + ' 个星期列表头没认出，格子是按列间距推的，请重点核对。');
    const firstBound = columns[0].left;
    const labeledRows = ocrRowLabels(lines, firstBound, header.cy);
    if (!labeledRows.length) {
      const loose = ocrLooseRows(lines, columns, header);
      if (!loose.length) return { rows: [], warnings };
      warnings.push('左侧没读出时间行，先按每个星期列里的文字块拼出课程；时间需要你补。');
      return { rows: loose, warnings };
    }
    const rows = labeledRows;
    const out = [];
    const flat = [];
    lines.forEach((line) => line.words.forEach((w) => flat.push(w)));
    rows.forEach((row, ri) => {
      const top = ri === 0 ? header.y1 + 2 : (rows[ri - 1].y + row.y) / 2;
      const bottom = ri === rows.length - 1 ? (height || Infinity) : (row.y + rows[ri + 1].y) / 2;
      columns.forEach((col) => {
        const cellWords = flat.filter((w) => {
          const cx = ocrCenterX(w);
          const cy = ocrCenterY(w);
          return cx >= col.left && cx < col.right && cy >= top && cy < bottom;
        });
        if (!cellWords.length) return;
        const text = ocrCellText(cellWords);
        const parsedList = parseCellContents(text);
        if (!parsedList.length) return;
        const when = row.startTime && row.endTime ? row.startTime + '-' + row.endTime : (row.periodText || '时间未读出');
        const missingTime = !row.startTime || !row.endTime;
        const timeNote = missingTime
          ? ('左侧没读出具体上课时间' + (row.periodText ? '（只看到 ' + row.periodText + '）' : '') + '，请补上')
          : '';
        parsedList.forEach((parsed, pi) => {
          const note = [timeNote, parsed.course ? '' : '格子里没认出课程名'].filter(Boolean).join('；');
          out.push(makeDraftRow({
            course: parsed.course,
            weekday: col.day,
            startTime: row.startTime,
            endTime: row.endTime,
            location: parsed.location || '',
            teacher: parsed.teacher || '',
            weeksText: parsed.weeksText || '',
            note,
          }, 'image', '图片网格 · 周' + DAY_NAMES[col.day - 1] + ' · ' + when + (parsedList.length > 1 ? ' · 第 ' + (pi + 1) + ' 门' : ''), text));
        });
      });
    });
    if (out.length) {
      if (rows.some((r) => r.fromPeriod)) warnings.push('左侧只写了节次，已按默认作息补出钟点（第1节 08:00 起）；如果学校作息不同，请在预览里改时间。');
      warnings.push('这是按图片里的星期列和时间行推断的；合并单元格、一个格子多门课或左侧时间没读全的课表可能漏读，请逐行核对。');
    }
    return { rows: out, warnings };
  }

  function fromOcr(ocr, opts) {
    const o = opts || {};
    const src = ocr || {};
    const label = o.label || '图片';
    const rawText = String(src.text || '');
    const listDraft = fromText(rawText, { origin: 'image', label, semester: o.semester });
    const grid = fromOcrGrid(src);
    const gridWarn = grid.rows.length ? (grid.warnings || []) : [];
    const listOk = listDraft.rows.filter((r) => r.ok).length;
    const gridOk = grid.rows.filter((r) => r.ok).length;
    const shared = {
      semester: listDraft.semester || o.semester,
      sourceText: rawText,
      skippedLines: listDraft.skippedLines || [],
    };
    let chosen;
    let notes;
    if (gridOk > listOk || (listOk === 0 && grid.rows.length > listDraft.rows.length)) {
      chosen = grid.rows;
      notes = gridWarn.concat(listDraft.skippedLines && listDraft.skippedLines.length
        ? ['还有 ' + listDraft.skippedLines.length + ' 行文字没排进网格，识别原文留在预览里。']
        : []);
    } else if (listOk > 0) {
      chosen = listDraft.rows;
      notes = listDraft.warnings.concat(gridWarn, '图片是按文字行识别的；如果原图是网格课表，请逐行核对星期与时间。');
    } else if (grid.rows.length) {
      chosen = grid.rows;
      notes = gridWarn.concat(listDraft.warnings);
    } else if (listDraft.rows.length) {
      chosen = listDraft.rows;
      notes = listDraft.warnings.concat(gridWarn);
    } else {
      chosen = [];
      notes = listDraft.warnings.concat(gridWarn, '图片里没认出课程。原文还在下面，可以逐行点“加入草稿”，或让 AI 帮着理一遍；不用重新导入图片。');
    }
    return finalizeDraft({ kind: 'image', label }, chosen, { semester: shared.semester, sourceText: shared.sourceText, skippedLines: shared.skippedLines, warnings: notes });
  }

  /* ── 自动识别文本类型 ─────────────────────────────────── */

  function looksLikeCsv(text) {
    const lines = str(text).split(/\r?\n/).filter((l) => l.trim()).slice(0, 2);
    if (!lines.length) return false;
    const delim = detectDelimiter(text);
    if (!delim) return false;
    if (delim === '\t' || delim === ';' || delim === ',') {
      const first = parseDelimited(lines[0], delim)[0] || [];
      if (headerMapOf(first.map(clean)).count >= 2) return true;
      if (lines[1]) {
        const second = parseDelimited(lines[1], delim)[0] || [];
        if (second.length >= 2 && (second.some((c) => timeRangeIn(clean(c))) || second.some((c) => dayOf(clean(c))))) return true;
      }
    }
    return false;
  }

  function parseAuto(text, opts) {
    const o = opts || {};
    const kind = String(o.kind || '').toLowerCase();
    const ct = String(o.contentType || '').toLowerCase();
    const label = o.label || '';
    const source = str(text);
    if (kind === 'ics' || /text\/calendar|application\/ics/.test(ct) || /BEGIN:VCALENDAR/i.test(source)) {
      return fromIcs(source, { label, semester: o.semester });
    }
    if (kind === 'json' || /application\/json/.test(ct)) return fromJson(source, { label });
    if (kind === 'html' || /text\/html|application\/xhtml/.test(ct)) return fromHtml(source, { label });
    if (kind === 'csv' || /text\/csv/.test(ct)) return fromCsv(source, { label });
    if (kind === 'text') return fromText(source, { label, origin: 'text' });
    const t = source.trim();
    if (/^BEGIN:VEVENT/i.test(t) || /BEGIN:VCALENDAR/i.test(t)) return fromIcs(source, { label, semester: o.semester });
    if (/^(?:\uFEFF)?[\[{]/.test(t)) {
      try { return fromJson(source, { label }); } catch (e) { /* 不是 JSON，继续嗅探 */ }
    }
    if (/<(?:!doctype\s+html|html|body|table)\b/i.test(t)) return fromHtml(source, { label });
    if (looksLikeCsv(source)) return fromCsv(source, { label });
    return fromText(source, { label, origin: 'text' });
  }

  return {
    MAX_WEEKS,
    MAX_ROWS,
    DAY_NAMES,
    DEFAULT_PERIOD_TIMES,
    parseCellContent,
    parseCellContents,
    normalize,
    key,
    dayOf,
    validTime,
    minutes,
    parseWeeks,
    formatWeeks,
    normalizeSemester,
    parseIsoDate,
    isoDateOf,
    weekIndexForDate,
    currentWeek,
    sameAttrs,
    planImport,
    makeDraftRow,
    fromCsv,
    fromJson,
    fromIcs,
    fromHtml,
    fromXlsx,
    fromText,
    fromOcr,
    parseAuto,
    looksLikeCsv,
  };
});
