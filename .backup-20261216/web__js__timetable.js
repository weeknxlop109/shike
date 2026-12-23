/* 拾课课程表：独立、可挂载的本地课程时段管理器。 */
(function (global) {
  'use strict';

  const DEFAULT_KEY = 'shike.timetable.v1';
  const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
  let active = null;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function uid() {
    return 'course-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function dayOf(value) {
    const s = String(value == null ? '' : value).trim().toLowerCase();
    if (/^[1-7]$/.test(s)) return Number(s);
    const m = s.match(/^(?:星期|周|礼拜)?([一二三四五六日天1-7])$/);
    if (!m) return null;
    const c = m[1];
    if (/^[1-7]$/.test(c)) return Number(c);
    return { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 }[c] || null;
  }

  function validTime(value) {
    const s = String(value == null ? '' : value).trim();
    const m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
  }

  function minutes(time) {
    const p = String(time).split(':');
    return Number(p[0]) * 60 + Number(p[1]);
  }

  function value(row, names) {
    for (const name of names) {
      if (row && row[name] != null && String(row[name]).trim()) return String(row[name]).trim();
    }
    return '';
  }

  function normalize(row, origin) {
    const course = value(row, ['course', '课程名', '课程', 'name', '名称']);
    const day = dayOf(value(row, ['weekday', 'day', '星期', '周几']));
    const startTime = validTime(value(row, ['startTime', 'start', '开始', '开始时间']));
    const endTime = validTime(value(row, ['endTime', 'end', '结束', '结束时间']));
    const location = value(row, ['location', '地点', '教室', 'room']);
    const errors = [];
    if (!course) errors.push('缺少课程名');
    if (!day) errors.push('星期须为 1-7 或周一至周日');
    if (!startTime) errors.push('开始时间须为 HH:mm');
    if (!endTime) errors.push('结束时间须为 HH:mm');
    if (startTime && endTime && minutes(endTime) <= minutes(startTime)) errors.push('结束时间必须晚于开始时间');
    if (errors.length) return { ok: false, errors, raw: row };
    return {
      ok: true,
      course,
      weekday: day,
      startTime,
      endTime,
      location,
      origin: origin || 'manual',
      createdAt: Date.now(),
    };
  }

  function key(row) {
    return [row.course, row.weekday, row.startTime, row.endTime, row.location].join('|').toLowerCase();
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const source = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      if (ch === '"') {
        if (quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = !quoted;
      } else if (ch === ',' && !quoted) {
        row.push(cell.trim()); cell = '';
      } else if ((ch === '\n' || ch === '\r') && !quoted) {
        if (ch === '\r' && source[i + 1] === '\n') i += 1;
        row.push(cell.trim()); cell = '';
        if (row.some((x) => x)) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell.trim());
    if (row.some((x) => x)) rows.push(row);
    if (!rows.length) return [];
    const headers = rows[0].map((x) => String(x).trim());
    return rows.slice(1).map((cells) => {
      const out = {};
      headers.forEach((h, i) => { out[h] = cells[i] || ''; });
      return out;
    });
  }

  function parseJson(text) {
    let data;
    try { data = JSON.parse(String(text || '')); } catch (e) { throw new Error('JSON 格式不正确'); }
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.courses)) return data.courses;
    throw new Error('JSON 需要是课程数组，或包含 courses 数组');
  }

  function readStore(key) {
    try {
      const raw = localStorage.getItem(key);
      const rows = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(rows)) return [];
      return rows.map((r) => normalize(r, r.origin || 'saved')).filter((r) => r.ok).map((r) => ({ ...r, id: String(r.id || uid()) }));
    } catch (e) {
      return [];
    }
  }

  function mount(container, options) {
    if (!container) throw new Error('课程表缺少挂载节点');
    if (active) active.destroy();
    const opts = options || {};
    const keyName = opts.storage || DEFAULT_KEY;
    let courses = readStore(keyName);
    let importPreview = null;
    let message = '';

    function save(meta) {
      let ok = true;
      try { localStorage.setItem(keyName, JSON.stringify(courses)); }
      catch (e) { ok = false; message = '本机保存失败：浏览器存储不可用；本次页面操作仍可继续，但刷新后会丢失。'; }
      if (ok && typeof opts.onChange === 'function') opts.onChange(courses.slice(), meta || {});
      return ok;
    }

    function merge(rows) {
      const seen = new Set(courses.map(key));
      let added = 0;
      rows.forEach((r) => {
        const normalized = r && r.ok === true ? r : normalize(r, 'import');
        if (!normalized.ok) return;
        const item = { ...normalized, id: uid() };
        if (seen.has(key(item))) return;
        seen.add(key(item));
        courses.push(item);
        added += 1;
      });
      courses.sort((a, b) => a.weekday - b.weekday || minutes(a.startTime) - minutes(b.startTime) || a.course.localeCompare(b.course, 'zh'));
      save({ type: 'import', added });
      return added;
    }

    function formRow() {
      const form = container.querySelector('[data-tt-form]');
      if (!form) return null;
      return {
        course: form.querySelector('[name=course]').value,
        weekday: form.querySelector('[name=weekday]').value,
        startTime: form.querySelector('[name=startTime]').value,
        endTime: form.querySelector('[name=endTime]').value,
        location: form.querySelector('[name=location]').value,
      };
    }

    function render() {
      const preview = importPreview;
      const rows = courses.length ? courses.map((c) => `<div class="tt-row" data-id="${esc(c.id)}">
        <div class="tt-day">周${DAY_NAMES[c.weekday - 1]}</div>
        <div class="tt-main"><b>${esc(c.course)}</b><span>${esc(c.startTime)}–${esc(c.endTime)}${c.location ? ' · ' + esc(c.location) : ''}</span></div>
        <button class="tt-delete" type="button" data-tt-delete="${esc(c.id)}" aria-label="删除 ${esc(c.course)}">删除</button>
      </div>`).join('') : '<p class="tt-empty">还没有课程。先手动加一节，或导入 CSV / JSON。</p>';
      const previewHtml = preview ? `<div class="tt-preview" data-tt-preview>
        <div class="tt-preview-head"><b>导入预览</b><span>${preview.valid.length} 条可加入 · ${preview.invalid.length} 条需修改</span></div>
        ${preview.invalid.length ? `<div class="tt-errors">${preview.invalid.slice(0, 8).map((x) => `<p>第 ${x.line} 行：${esc(x.errors.join('、'))}</p>`).join('')}</div>` : ''}
        ${preview.valid.length ? `<div class="tt-preview-list">${preview.valid.slice(0, 8).map((x) => `<span>周${DAY_NAMES[x.weekday - 1]} ${esc(x.startTime)}–${esc(x.endTime)} · ${esc(x.course)}</span>`).join('')}${preview.valid.length > 8 ? `<span>还有 ${preview.valid.length - 8} 条</span>` : ''}</div>` : ''}
        <div class="tt-actions"><button type="button" class="tt-primary" data-tt-confirm ${preview.valid.length ? '' : 'disabled'}>合并可用课程</button><button type="button" class="tt-secondary" data-tt-cancel>取消</button></div>
      </div>` : '';
      container.innerHTML = `<div class="tt-shell">
        <div class="tt-intro"><p class="tt-kicker">多课程课表</p><h2>把每门课都放进来</h2><p>每一行是一门课的一次上课时段；同一门课一周多天就填多行。课程表只保存在本机。</p></div>
        <div class="tt-card" data-tt-form>
          <div class="tt-form-grid"><label>课程名<input name="course" placeholder="例：高等数学"></label><label>星期<select name="weekday"><option value="">选择</option>${DAY_NAMES.map((d, i) => `<option value="${i + 1}">周${d}</option>`).join('')}</select></label><label>开始<input name="startTime" type="time" value="08:00"></label><label>结束<input name="endTime" type="time" value="09:40"></label><label class="tt-wide">地点（可选）<input name="location" placeholder="例：A101"></label></div>
          <button type="button" class="tt-primary" data-tt-add>加进课程表</button>
          <p class="tt-hint">手动输入支持课程名、单个星期、起止时间和地点；不解析自然语言、学期周次或图片课表。</p>
        </div>
        <div class="tt-card"><div class="tt-section-head"><b>已加入 · ${courses.length} 个时段</b><div class="tt-actions"><button type="button" class="tt-secondary" data-tt-import>导入 CSV / JSON</button><button type="button" class="tt-secondary" data-tt-export ${courses.length ? '' : 'disabled'}>导出 JSON</button></div></div><input type="file" data-tt-file accept=".csv,.json,text/csv,application/json" hidden>${rows}</div>
        ${previewHtml}
        ${message ? `<p class="tt-message" role="status">${esc(message)}</p>` : ''}
        <p class="tt-foot">CSV 表头建议：课程名,星期,开始时间,结束时间,地点。重复时段不会重复加入。</p>
      </div>`;
    }

    function onClick(ev) {
      const t = ev.target.closest('[data-tt-add],[data-tt-import],[data-tt-export],[data-tt-delete],[data-tt-confirm],[data-tt-cancel]');
      if (!t || !container.contains(t)) return;
      if (t.hasAttribute('data-tt-add')) {
        const r = normalize(formRow(), 'manual');
        if (!r.ok) { message = r.errors.join('；'); render(); return; }
        const added = merge([r]);
        if (message && message.indexOf('本机保存失败') === 0) {
          render();
          return;
        }
        message = added ? '已加入课程表' : '这节课已经在课程表里';
        render();
      } else if (t.hasAttribute('data-tt-import')) {
        const input = container.querySelector('[data-tt-file]'); if (input) input.click();
      } else if (t.hasAttribute('data-tt-export')) {
        const blob = new Blob([JSON.stringify({ app: '拾课课程表', version: 1, courses }, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'shike-timetable.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 0);
      } else if (t.hasAttribute('data-tt-delete')) {
        courses = courses.filter((c) => c.id !== t.getAttribute('data-tt-delete')); save({ type: 'delete' }); render();
      } else if (t.hasAttribute('data-tt-confirm')) {
        const added = merge((importPreview && importPreview.valid) || []);
        importPreview = null;
        if (!message || message.indexOf('本机保存失败') !== 0) message = '已合并 ' + added + ' 个新时段；重复项已跳过。';
        render();
      } else if (t.hasAttribute('data-tt-cancel')) { importPreview = null; message = ''; render(); }
    }

    async function onFile(ev) {
      const file = ev.target.files && ev.target.files[0]; ev.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const raw = /\.json$/i.test(file.name) ? parseJson(text) : parseCsv(text);
        const valid = []; const invalid = [];
        raw.forEach((row, i) => { const r = normalize(row, 'import'); if (r.ok) valid.push(r); else invalid.push({ line: i + 2, errors: r.errors }); });
        importPreview = { valid, invalid }; message = ''; render();
      } catch (e) { importPreview = null; message = String(e.message || '文件读不了'); render(); }
    }

    container.addEventListener('click', onClick);
    const onChange = (ev) => { if (ev.target.matches('[data-tt-file]')) onFile(ev); };
    container.addEventListener('change', onChange);
    const api = {
      getCourses: () => courses.map((x) => ({ ...x })),
      addCourse: (row) => { const n = normalize(row, 'api'); if (!n.ok) return n; const added = merge([n]); render(); return { ok: added > 0, added }; },
      importFile: onFile,
      exportJSON: () => JSON.stringify({ app: '拾课课程表', version: 1, courses }, null, 2),
      destroy: () => { container.removeEventListener('click', onClick); container.removeEventListener('change', onChange); container.innerHTML = ''; if (active && active.api === api) active = null; },
    };
    active = { api, destroy: api.destroy };
    render();
    return api;
  }

  global.ShikeTimetable = { mount };
})(window);
