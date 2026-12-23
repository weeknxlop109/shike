/* 拾课课程表：独立、可挂载的本地课程表（导入管线 + 学期/周次 + 撤销）。 */
(function (global) {
  'use strict';

  const DEFAULT_KEY = 'shike.timetable.v2';
  const LEGACY_KEY = 'shike.timetable.v1';
  const STORE_VERSION = 2;
  const MAX_FILE_BYTES = 3 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
  const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
  const P = global.ShikeTimetableParse;
  let active = null;
  let instanceSeq = 0;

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

  function copyCourse(c) {
    return { ...c, weeks: Array.isArray(c.weeks) ? c.weeks.slice() : c.weeks };
  }

  function envelope(courses, semester) {
    return { app: '拾课课程表', version: STORE_VERSION, semester: semester || null, courses: courses.map(copyCourse) };
  }

  function readCourses(list) {
    const src = Array.isArray(list) ? list : [];
    return src.map((r) => {
      if (!r || typeof r !== 'object') return null;
      const n = P.normalize(r, r.origin || 'saved');
      if (!n.ok) return null;
      return {
        id: String(r.id || uid()),
        course: n.course,
        weekday: n.weekday,
        startTime: n.startTime,
        endTime: n.endTime,
        location: n.location,
        teacher: n.teacher,
        weeks: n.weeks,
        origin: n.origin,
        createdAt: Number(r.createdAt) || Date.now(),
      };
    }).filter(Boolean);
  }

  function readState(keyName, legacyName) {
    try {
      const raw = localStorage.getItem(keyName);
      if (raw) {
        const data = JSON.parse(raw);
        if (Array.isArray(data)) return { courses: readCourses(data), semester: null };
        if (data && typeof data === 'object') {
          const sem = P.normalizeSemester(data.semester);
          return { courses: readCourses(data.courses), semester: sem.ok && sem.semester ? sem.semester : null };
        }
      }
    } catch (e) { /* 坏数据按空课表处理 */ }
    if (legacyName && legacyName !== keyName) {
      try {
        const old = localStorage.getItem(legacyName);
        if (old) {
          const arr = JSON.parse(old);
          if (Array.isArray(arr)) {
            const courses = readCourses(arr);
            try {
              localStorage.setItem(keyName, JSON.stringify(envelope(courses, null)));
              localStorage.removeItem(legacyName);
            } catch (e) { /* 迁移写不进去就留着旧键，下次再试 */ }
            return { courses, semester: null };
          }
        }
      } catch (e) { /* 旧键坏了就当没有 */ }
    }
    return { courses: [], semester: null };
  }

  function fileKind(name, type) {
    const mime = String(type || '').toLowerCase();
    const path = String(name || '').split(/[?#]/)[0];
    const ext = (path.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const e = ext.toLowerCase();
    if (e === 'ics' || e === 'ical') return 'ics';
    if (e === 'json') return 'json';
    if (e === 'html' || e === 'htm') return 'html';
    if (e === 'csv' || e === 'tsv') return 'csv';
    if (e === 'xlsx') return 'xlsx';
    if (e === 'png' || e === 'jpg' || e === 'jpeg' || e === 'webp' || e === 'bmp' || e === 'gif') return 'image';
    if (/text\/calendar|application\/ics/.test(mime)) return 'ics';
    if (/application\/json/.test(mime)) return 'json';
    if (/text\/html|application\/xhtml/.test(mime)) return 'html';
    if (/text\/csv/.test(mime)) return 'csv';
    if (/spreadsheetml\.sheet/.test(mime)) return 'xlsx';
    if (/^image\//.test(mime)) return 'image';
    return '';
  }

  function apiUrl(path) {
    try {
      if (global.location && global.location.protocol === 'file:') {
        return String(global.SHIKE_LOCAL_ORIGIN || 'http://127.0.0.1:8791').replace(/\/+$/, '') + path;
      }
    } catch (e) { /* 用相对地址 */ }
    return path;
  }

  function mount(container, options) {
    if (!container) throw new Error('课程表缺少挂载节点');    if (!P) throw new Error('课程表解析模块未加载（缺少 timetable_parse.js）');
    if (active) active.destroy();
    const opts = options || {};
    const keyName = opts.storage || DEFAULT_KEY;
    const legacyName = keyName === DEFAULT_KEY ? LEGACY_KEY : '';
    const loaded = readState(keyName, legacyName);
    const instanceId = ++instanceSeq;
    const pasteId = 'ttPaste-' + instanceId;
    const linkId = 'ttLink-' + instanceId;
    const modeName = 'ttImportMode-' + instanceId;
    const listId = 'ttList-' + instanceId;
    const root = document.createElement('div');
    root.className = 'tt-root';
    container.innerHTML = '';
    container.appendChild(root);

    let courses = loaded.courses;
    let semester = loaded.semester;
    let formOpen = false;
    let importOpen = false;
    let draft = null;
    let importMode = 'merge';
    let pasted = null;
    let pasteText = '';
    let linkText = '';
    let busy = false;
    let editingId = null;
    let editInput = null;
    let semesterOpen = false;
    let semesterInput = null;
    let weekView; // undefined = 本周（自动）, null = 全部周, number = 指定周
    let listOpen = false;
    let message = '';
    let lastImport = null;
    let aiBusy = false;
    let aiPrevious = null;
    let aiError = '';

    function nowMs() {
      if (typeof opts.now === 'function') {
        try {
          const v = opts.now();
          if (v != null && !Number.isNaN(new Date(v).getTime())) return v;
        } catch (e) { /* 用系统时间 */ }
      }
      return Date.now();
    }

    function autoWeek() { return semester ? P.currentWeek(semester, nowMs()) : null; }

    function effectiveWeek() {
      if (!semester) return null;
      if (weekView === null) return null;
      if (typeof weekView === 'number' && weekView >= 1 && weekView <= semester.totalWeeks) return weekView;
      return autoWeek();
    }

    function visibleCourses() {
      const w = effectiveWeek();
      const list = w == null ? courses.slice() : courses.filter((c) => !c.weeks || c.weeks.indexOf(w) >= 0);
      return { w, list };
    }

    function sortCourses() {
      courses.sort((a, b) => a.weekday - b.weekday || P.minutes(a.startTime) - P.minutes(b.startTime) || a.course.localeCompare(b.course, 'zh'));
    }

    function save(meta) {
      let ok = true;
      try { localStorage.setItem(keyName, JSON.stringify(envelope(courses, semester))); }
      catch (e) { ok = false; message = '本机保存失败：浏览器存储不可用；本次操作只在当前页面生效，刷新后会丢失。'; }
      if (ok && typeof opts.onChange === 'function') {
        try { opts.onChange(courses.map(copyCourse), meta || {}); } catch (e) { /* 页面回调失败不影响课表 */ }
      }
      return ok;
    }

    function dayOptions(value) {
      const day = P.dayOf(value);
      const raw = value == null ? '' : String(value).trim();
      let html = '<option value="">选星期</option>';
      for (let i = 1; i <= 7; i += 1) html += `<option value="${i}"${day === i ? ' selected' : ''}>周${DAY_NAMES[i - 1]}</option>`;
      if (!day && raw) html += `<option value="${esc(raw)}" selected>${esc(raw)}</option>`;
      return html;
    }

    function heroHtml() {
      return `<button type="button" class="tt-import-hero" data-tt-import aria-expanded="${importOpen}">
        <span class="tt-import-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/><path d="M12 15V3"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/></svg></span>
        <span class="tt-import-txt"><b>导入课程表</b><span>文件 · 拍照 · 粘贴 · 链接 · 只保存在本机</span></span>
        <span class="tt-chev" aria-hidden="true">›</span>
      </button>`;
    }

    function importPanelHtml() {
      const off = busy ? ' disabled' : '';
      return `<div class="tt-card tt-import-panel" data-tt-import-panel>
        <div class="tt-section-head"><b>选择导入方式</b><button type="button" class="tt-secondary tt-mini" data-tt-import-close>收起</button></div>
        <button type="button" class="tt-choice" data-tt-pick-file${off}><b>选文件</b><span>CSV / XLSX / JSON / ICS / HTML / TXT，≤ 3 MB</span></button>
        <div class="tt-choice-row">
          <button type="button" class="tt-choice" data-tt-pick-camera${off}><b>拍课表</b><span>手机直接拍照</span></button>
          <button type="button" class="tt-choice" data-tt-pick-image${off}><b>选图片</b><span>相册里的截图</span></button>
        </div>
        <p class="tt-hint">图片在本机识别文字，不发原图；能读齐就直接生成课表。缺时间、地点或有读不全的行时，自动把识别文字交给本机问答服务补全（配置在线模型时由该服务转发）；仍不全才保留原文和预览，可以逐行补，或再点 AI 辅助整理。</p>
        <div class="tt-sub">
          <label class="tt-field-label" for="${pasteId}">粘贴文本或网页表格</label>
          <textarea id="${pasteId}" data-tt-pastebox rows="3" placeholder="在这里按 Ctrl+V 粘贴：从教务系统、微信或 Excel 复制的内容都行。">${esc(pasteText)}</textarea>
          <button type="button" class="tt-secondary" data-tt-paste-read${off}>导入粘贴内容</button>
        </div>
        <div class="tt-sub">
          <label class="tt-field-label" for="${linkId}">课程表链接</label>
          <input id="${linkId}" data-tt-link-input type="url" inputmode="url" placeholder="https://…/timetable.ics 或公开课表网页" value="${esc(linkText)}" autocomplete="off" spellcheck="false">
          <button type="button" class="tt-secondary" data-tt-link-go${off}>${busy ? '读取中…' : '从链接读取'}</button>
          <p class="tt-hint">由本机服务读取公开页面，不携带你的登录信息；需要登录的教务系统，请直接复制页面内容到上面粘贴。</p>
        </div>
        <div class="tt-sub tt-sub-last">
          <button type="button" class="tt-secondary" data-tt-template${off}>下载空白模板（CSV）</button>
          <p class="tt-hint">不知道格式时，先下模板填好再导入。</p>
        </div>
      </div>`;
    }

    function previewModel() {
      if (!draft) return null;
      const included = draft.rows.filter((r) => r.include);
      const validRows = included.filter((r) => r.ok);
      const invalidRows = included.filter((r) => !r.ok);
      const plan = P.planImport(courses, validRows.map((r) => r.norm), importMode);
      const statusByNorm = new Map();
      const addKey = importMode === 'replace' ? 'write' : 'add';
      const addText = importMode === 'replace' ? '将写入' : '新增';
      plan.adds.forEach((r) => statusByNorm.set(r, { key: addKey, text: addText }));
      plan.updates.forEach((u) => statusByNorm.set(u.after, { key: 'update', text: '更新' }));
      plan.same.forEach((r) => statusByNorm.set(r, { key: 'same', text: '已存在' }));
      plan.duplicates.forEach((r) => statusByNorm.set(r, { key: 'dup', text: '重复' }));
      return { included, validRows, invalidRows, plan, statusByNorm };
    }

    function summaryText(m) {
      const parts = ['共 ' + draft.rows.length + ' 行', '已勾选 ' + m.included.length];
      if (importMode === 'replace') {
        parts.push('将写入 ' + m.plan.adds.length + ' 条');
        if (m.plan.duplicates.length) parts.push('重复 ' + m.plan.duplicates.length + ' 条（跳过）');
      } else {
        if (m.plan.adds.length) parts.push('新增 ' + m.plan.adds.length + ' 条');
        if (m.plan.updates.length) parts.push('更新 ' + m.plan.updates.length + ' 条');
        if (m.plan.same.length) parts.push('已存在 ' + m.plan.same.length + ' 条');
        if (m.plan.duplicates.length) parts.push('重复 ' + m.plan.duplicates.length + ' 条（跳过）');
      }
      if (m.invalidRows.length) parts.push('需补全 ' + m.invalidRows.length + ' 条');
      if (importMode === 'replace' && courses.length) parts.push('替换现有 ' + courses.length + ' 条');
      return parts.join(' · ');
    }

    function draftStatus(row, status) {
      if (!row.include) return { key: 'off', text: '不导入' };
      if (!row.ok) return { key: 'bad', text: '需补全' };
      return status || { key: importMode === 'replace' ? 'write' : 'add', text: importMode === 'replace' ? '将写入' : '新增' };
    }

    function draftRowHtml(row, idx, status) {
      const input = row.input || {};
      const st = draftStatus(row, status);
      const err = row.errors && row.errors.length ? row.errors.join('；') : '';
      const note = row.note || '';
      const msg = [];
      if (err) msg.push(`<span class="tt-row-err">${esc(err)}</span>`);
      if (note) msg.push(`<span class="tt-row-note">${esc(note)}</span>`);
      return `<div class="tt-draft${row.ok ? '' : ' tt-draft-bad'}${row.include ? '' : ' tt-draft-off'}" data-idx="${idx}">
        <div class="tt-draft-head">
          <label class="tt-draft-check"><input type="checkbox" data-tt-row-include${row.include ? ' checked' : ''}><span>${esc(row.ref || ('第 ' + (idx + 1) + ' 条'))}</span></label>
          <span class="tt-status tt-status-${st.key}">${esc(st.text)}</span>
        </div>
        <div class="tt-draft-grid">
          <label>课程名<input data-field="course" value="${esc(input.course)}" autocomplete="off"></label>
          <label>星期<select data-field="weekday">${dayOptions(input.weekday)}</select></label>
          <label>开始<input data-field="startTime" value="${esc(input.startTime)}" placeholder="未读出" inputmode="numeric" autocomplete="off"></label>
          <label>结束<input data-field="endTime" value="${esc(input.endTime)}" placeholder="未读出" inputmode="numeric" autocomplete="off"></label>
          <label>地点<input data-field="location" value="${esc(input.location)}" autocomplete="off"></label>
          <label>周次<input data-field="weeksText" value="${esc(input.weeksText)}" placeholder="每周" autocomplete="off"></label>
          <label>教师<input data-field="teacher" value="${esc(input.teacher)}" autocomplete="off"></label>
        </div>
        ${msg.length ? `<p class="tt-row-msg">${msg.join(' · ')}</p>` : ''}
        ${row.raw ? `<p class="tt-raw" title="原文">原文：${esc(row.raw)}</p>` : ''}
      </div>`;
    }

    function sourcePanelHtml() {
      if (!draft || !draft.sourceText) return '';
      const isOcr = draft.source && draft.source.kind === 'image';
      const skipped = Array.isArray(draft.skippedLines) ? draft.skippedLines : [];
      const open = skipped.length > 0 || draft.rows.length === 0 || draft.rows.some((r) => !r.ok);
      const shown = skipped.slice(0, 80);
      const list = shown.length
        ? `<ul class="tt-source-list">${shown.map((line, i) => `<li><span>${esc(line.text)}</span><button type="button" class="tt-secondary tt-mini" data-tt-source-add="${i}">加入草稿</button></li>`).join('')}</ul>`
        : '';
      const more = skipped.length > shown.length ? `<p class="tt-hint">还有 ${skipped.length - shown.length} 行没列出；可以在下面的原文里复制。</p>` : '';
      const text = String(draft.sourceText || '');
      const shortText = text.length > 6000 ? text.slice(0, 6000) + '\n…（后略）' : text;
      return `<details class="tt-source"${open ? ' open' : ''}>
        <summary>${isOcr ? '识别原文' : '原始文本'}${skipped.length ? '（另有 ' + skipped.length + ' 行没排进课表）' : ''}</summary>
        <p class="tt-hint">${draft.rows.length ? '本机只排出了 ' + draft.rows.length + ' 条' : '本机没有排出课程'}。原文还在这里，可以点一行的「加入草稿」再改，不用重新导入。</p>
        ${list}${more}
        <textarea class="tt-source-text" readonly rows="6" aria-label="识别原文">${esc(shortText)}</textarea>
      </details>`;
    }

    function aiPanelHtml() {
      if (!draft || !draft.sourceText || !draft.source || draft.source.kind !== 'image') return '';
      const restore = aiPrevious ? '<button type="button" class="tt-secondary tt-mini" data-tt-ai-restore>恢复本机识别结果</button>' : '';
      return `<div class="tt-ai">
        <div class="tt-ai-head"><b>没认全？让 AI 再理一遍</b><span class="tt-tag tt-tag-soft">只发识别文字，不发原图</span></div>
        <p class="tt-hint">AI 会用识别出的文字补漏、重新排星期和时间；结果不会自动保存，必须你逐行核对。不对可以恢复本机识别结果。</p>
        <div class="tt-actions"><button type="button" class="tt-secondary" data-tt-ai-parse${aiBusy ? ' disabled' : ''}>${aiBusy ? 'AI 正在整理…' : 'AI 辅助整理'}</button>${restore}</div>
        ${aiError ? `<p class="tt-row-err tt-ai-error">${esc(aiError)}</p>` : ''}
      </div>`;
    }

    function previewHtml() {
      const m = previewModel();
      const sem = draft.semester;
      const warnings = (draft.warnings || []).filter(Boolean);
      const warnHtml = warnings.length
        ? `<div class="tt-warnings">${warnings.slice(0, 6).map((w) => `<p>${esc(w)}</p>`).join('')}${warnings.length > 6 ? `<p>另有 ${warnings.length - 6} 条提示</p>` : ''}</div>`
        : '';
      const semHtml = sem
        ? `<p class="tt-semnote">这份内容带有学期：${esc(sem.name)} · ${esc(sem.startDate)} 起 · 共 ${sem.totalWeeks} 周。确认时会采用它${semester ? '（替换当前学期设置）' : ''}。</p>`
        : '';
      const rows = draft.rows.map((row, i) => draftRowHtml(row, i, m.statusByNorm.get(row.norm))).join('');
      const emptyRows = draft.rows.length ? '' : '<p class="tt-empty">没有自动认出课程。识别原文在下面，可以点一行的「加入草稿」，或让 AI 帮着理一遍；不用重新导入。</p>';
      const label = draft.source && draft.source.label ? draft.source.label : '导入内容';
      const hint = importMode === 'replace'
        ? '替换会移除现有课程；确认后仍可撤销一次。'
        : '按课程、星期、时间、周次判断是否已有；地点或教师变了就更新，不会新增一条。';
      return `<div class="tt-preview" data-tt-preview>
        <div class="tt-section-head tt-preview-head"><b title="${esc(label)}">导入预览 · ${esc(label)}</b><span data-tt-preview-summary>${summaryText(m)}</span></div>
        ${semHtml}${warnHtml}${aiPanelHtml()}${sourcePanelHtml()}${emptyRows}
        <div class="tt-preview-list">${rows}</div>
        <div class="tt-mode" role="group" aria-label="导入方式">
          <label><input type="radio" name="${esc(modeName)}" data-tt-mode value="merge"${importMode === 'merge' ? ' checked' : ''}> 合并到现有课表</label>
          <label><input type="radio" name="${esc(modeName)}" data-tt-mode value="replace"${importMode === 'replace' ? ' checked' : ''}> 替换现有整张课表</label>
        </div>
        <p class="tt-hint">${hint}</p>
        <div class="tt-actions"><button type="button" class="tt-primary" data-tt-confirm${draft.rows.length ? '' : ' disabled'}>确认导入</button><button type="button" class="tt-secondary" data-tt-cancel>取消</button></div>
      </div>`;
    }

    function formHtml() {
      return `<div class="tt-card" data-tt-form>
        <div class="tt-form-grid">
          <label class="tt-wide">课程名<input name="course" placeholder="例：高等数学" autocomplete="off"></label>
          <label>星期<select name="weekday">${dayOptions('')}</select></label>
          <label>开始<input name="startTime" type="time" value="08:00"></label>
          <label>结束<input name="endTime" type="time" value="09:40"></label>
          <label>地点（可选）<input name="location" placeholder="例：A101" autocomplete="off"></label>
          <label>周次（可选）<input name="weeksText" placeholder="留空=每周；例 1-16周(单)" autocomplete="off"></label>
          <label>教师（可选）<input name="teacher" placeholder="例：王老师" autocomplete="off"></label>
        </div>
        <button type="button" class="tt-primary" data-tt-add>加进课程表</button>
        <p class="tt-hint">只填课程名、星期、起止时间就能加；周次与教师可留空。</p>
      </div>`;
    }

    function semesterFormHtml() {
      const base = semesterInput || semester || { name: '', startDate: '', totalWeeks: 20 };
      const total = base.totalWeeks == null || base.totalWeeks === '' ? 20 : base.totalWeeks;
      return `<div class="tt-card" data-tt-semester-form>
        <div class="tt-section-head"><b>${semester ? '学期设置' : '设置学期'}</b></div>
        <div class="tt-form-grid">
          <label class="tt-wide">学期名称<input name="semName" value="${esc(base.name || '')}" placeholder="例：2026 秋季学期" autocomplete="off"></label>
          <label>第 1 周周一日期<input name="semStart" type="date" value="${esc(base.startDate || '')}"></label>
          <label>总周数<input name="semTotal" type="number" min="1" max="${P.MAX_WEEKS}" value="${esc(total)}" inputmode="numeric"></label>
        </div>
        <div class="tt-actions tt-sem-actions">
          <button type="button" class="tt-primary" data-tt-semester-save>保存学期</button>
          <button type="button" class="tt-secondary" data-tt-semester-cancel>取消</button>
          ${semester ? '<button type="button" class="tt-delete tt-semclear" data-tt-semester-clear>清除学期</button>' : ''}
        </div>
        <p class="tt-hint">第 1 周从填写的周一开始；每门课按「周次」分到各周显示，留空的课每周都上。</p>
      </div>`;
    }

    function semesterBarHtml() {
      if (semesterOpen) return semesterFormHtml();
      if (!semester) {
        return `<div class="tt-sembar tt-sembar-empty"><span>还没设置学期。设好第 1 周的周一后，课表可以按周分开看。</span><button type="button" class="tt-secondary tt-mini" data-tt-semester-edit>设置学期</button></div>`;
      }
      const cur = autoWeek();
      const w = effectiveWeek();
      const explicitAll = weekView === null;
      const autoActive = weekView === undefined;
      const label = w != null
        ? `<b>第 ${w} 周</b><span>共 ${semester.totalWeeks} 周</span>`
        : explicitAll
          ? `<b>全部周</b><span>共 ${semester.totalWeeks} 周</span>`
          : `<b>全部周</b><span>${cur == null ? '当前不在学期内' : '共 ' + semester.totalWeeks + ' 周'}</span>`;
      const base = w != null ? w : null;
      const prevDis = base == null || base <= 1;
      const nextDis = base == null || base >= semester.totalWeeks;
      return `<div class="tt-sembar" data-tt-sembar>
        <div class="tt-weekbar">
          <button type="button" class="tt-weeknav" data-tt-week="prev" aria-label="上一周"${prevDis ? ' disabled' : ''}>‹</button>
          <span class="tt-weeklabel">${label}</span>
          <button type="button" class="tt-weeknav" data-tt-week="next" aria-label="下一周"${nextDis ? ' disabled' : ''}>›</button>
          <span class="tt-weekchips">
            <button type="button" class="tt-weekchip${autoActive ? ' is-on' : ''}" data-tt-week="today" aria-pressed="${autoActive}">本周</button>
            <button type="button" class="tt-weekchip${explicitAll ? ' is-on' : ''}" data-tt-week="all" aria-pressed="${explicitAll}">全部周</button>
          </span>
        </div>
        <div class="tt-semline"><span>${esc(semester.name)} · ${esc(semester.startDate)} 起</span><button type="button" class="tt-secondary tt-mini" data-tt-semester-edit>改学期</button></div>
      </div>`;
    }

    function editValues(c) {
      return {
        course: c.course,
        weekday: c.weekday,
        startTime: c.startTime,
        endTime: c.endTime,
        location: c.location,
        weeksText: c.weeks ? P.formatWeeks(c.weeks) : '',
        teacher: c.teacher,
      };
    }

    function editRowHtml(c) {
      const v = editInput || editValues(c);
      return `<div class="tt-row tt-row-edit" data-id="${esc(c.id)}">
        <div class="tt-editrow" data-tt-edit-form="${esc(c.id)}">
          <div class="tt-form-grid">
            <label class="tt-wide">课程名<input name="editCourse" value="${esc(v.course)}" autocomplete="off"></label>
            <label>星期<select name="editWeekday">${dayOptions(v.weekday)}</select></label>
            <label>开始<input name="editStart" type="time" value="${esc(v.startTime)}"></label>
            <label>结束<input name="editEnd" type="time" value="${esc(v.endTime)}"></label>
            <label>地点（可选）<input name="editLocation" value="${esc(v.location)}" autocomplete="off"></label>
            <label>周次（可选）<input name="editWeeks" value="${esc(v.weeksText)}" placeholder="留空=每周" autocomplete="off"></label>
            <label>教师（可选）<input name="editTeacher" value="${esc(v.teacher)}" autocomplete="off"></label>
          </div>
          <div class="tt-actions">
            <button type="button" class="tt-primary" data-tt-edit-save="${esc(c.id)}">保存</button>
            <button type="button" class="tt-secondary" data-tt-edit-cancel="${esc(c.id)}">取消</button>
          </div>
        </div>
      </div>`;
    }

    function rowHtml(c) {
      if (editingId === c.id) return editRowHtml(c);
      const weeksTag = c.weeks ? `<span class="tt-tag">${esc(P.formatWeeks(c.weeks))}</span>` : (semester ? '<span class="tt-tag tt-tag-soft">每周</span>' : '');
      const teacherTag = c.teacher ? `<span class="tt-tag tt-tag-soft">${esc(c.teacher)}</span>` : '';
      const tags = weeksTag || teacherTag ? `<span class="tt-tags">${weeksTag}${teacherTag}</span>` : '';
      return `<div class="tt-row" data-id="${esc(c.id)}">
        <button type="button" class="tt-open" data-tt-open="${esc(c.id)}" aria-label="看 ${esc(c.course)} 的知识点">
          <span class="tt-day">周${DAY_NAMES[c.weekday - 1]}</span>
          <span class="tt-main"><b>${esc(c.course)}</b><span>${esc(c.startTime)}–${esc(c.endTime)}${c.location ? ' · ' + esc(c.location) : ''}</span>${tags}<span class="tt-go">看这门课的知识</span></span>
          <span class="tt-chev" aria-hidden="true">›</span>
        </button>
        <span class="tt-row-tools">
          <button class="tt-edit" type="button" data-tt-edit="${esc(c.id)}" aria-label="编辑 ${esc(c.course)}">改</button>
          <button class="tt-delete" type="button" data-tt-delete="${esc(c.id)}" aria-label="删除 ${esc(c.course)}">删除</button>
        </span>
      </div>`;
    }

    function emptyHtml(w) {
      if (!courses.length) return '<p class="tt-empty">还没有课程。先点上面的「导入课程表」，或手动加一节。</p>';
      if (w != null) return `<p class="tt-empty">第 ${w} 周没有课。切到「全部周」可以看整学期。</p>`;
      return '<p class="tt-empty">还没有课程。</p>';
    }

    function gridBlocks() {
      const labels = ['第一二节', '第三四节', '第五六节', '第七八节', '第九十节', '第十一十二节'];
      const times = P.DEFAULT_PERIOD_TIMES || [];
      return labels.map((label, i) => {
        const first = times[i * 2] || ['', ''];
        const last = times[i * 2 + 1] || first;
        return { label, start: first[0], end: last[1] };
      }).filter((b) => b.start && b.end);
    }

    function gridSlot(c, blocks) {
      const s = P.minutes(c.startTime);
      const e = P.minutes(c.endTime);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
      const hits = [];
      blocks.forEach((b, i) => {
        const overlap = Math.min(e, P.minutes(b.end)) - Math.max(s, P.minutes(b.start));
        if (overlap > 0) hits.push(i);
      });
      if (!hits.length) return null;
      return { a: hits[0], b: hits[hits.length - 1] };
    }

    function gridTone(course) {
      let sum = 0;
      for (const ch of String(course || '')) sum = (sum + ch.codePointAt(0)) % 6;
      return sum;
    }

    function gridCardHtml(c, w) {
      const weeks = w == null ? `<span class="tt-gweeks">${esc(c.weeks ? P.formatWeeks(c.weeks) : '每周')}</span>` : '';
      const pieces = [`周${DAY_NAMES[c.weekday - 1]}`, c.startTime + '–' + c.endTime, c.location, c.teacher, c.weeks ? P.formatWeeks(c.weeks) : '每周'].filter(Boolean);
      return `<button type="button" class="tt-gcard tt-tone-${gridTone(c.course)}" data-tt-open="${esc(c.id)}" data-tt-grid-card="${esc(c.id)}" title="${esc(c.course + ' · ' + pieces.join(' · '))}" aria-label="看 ${esc(c.course)} 的知识点">
        <span class="tt-gname">${esc(c.course)}</span>
        ${c.teacher ? `<span class="tt-gmeta">${esc(c.teacher)}</span>` : ''}
        ${c.location ? `<span class="tt-gmeta">${esc(c.location)}</span>` : ''}
        ${weeks}
      </button>`;
    }

    function buildGridDay(items, n) {
      const cells = new Array(n).fill(null);
      const covered = new Array(n).fill(false);
      const pending = items.slice().sort((x, y) => x.slot.a - y.slot.a || x.slot.b - y.slot.b || P.minutes(x.c.startTime) - P.minutes(y.c.startTime));
      for (let r = 0; r < n; r += 1) {
        if (covered[r]) continue;
        const starts = pending.filter((x) => !x.placed && x.slot.a === r);
        if (!starts.length) continue;
        const group = starts.slice();
        let spanEnd = Math.max(...group.map((x) => Math.min(x.slot.b, n - 1)));
        let changed = true;
        while (changed) {
          changed = false;
          pending.forEach((x) => {
            if (x.placed || group.includes(x)) return;
            if (x.slot.a <= spanEnd && x.slot.b >= r) {
              group.push(x);
              const end = Math.min(x.slot.b, n - 1);
              if (end > spanEnd) { spanEnd = end; changed = true; }
            }
          });
        }
        group.forEach((x) => { x.placed = true; });
        cells[r] = {
          span: spanEnd - r + 1,
          courses: group.slice().sort((x, y) => P.minutes(x.c.startTime) - P.minutes(y.c.startTime) || x.c.course.localeCompare(y.c.course, 'zh')),
        };
        for (let i = r + 1; i <= spanEnd; i += 1) covered[i] = true;
      }
      return { cells, covered };
    }

    function weekGridHtml(list, w) {
      if (!list.length) return '';
      const blocks = gridBlocks();
      if (!blocks.length) return '';
      const daysCount = list.some((c) => c.weekday === 7) ? 7 : 6;
      const items = list.map((c) => ({ c, slot: gridSlot(c, blocks), placed: false }));
      const extras = items.filter((x) => !x.slot).map((x) => x.c);
      const layouts = [];
      for (let d = 1; d <= daysCount; d += 1) layouts.push(buildGridDay(items.filter((x) => x.slot && x.c.weekday === d), blocks.length));
      const isThisWeek = w != null && autoWeek() === w;
      let today = null;
      if (isThisWeek) {
        const jsDay = new Date(nowMs()).getDay();
        today = jsDay === 0 ? 7 : jsDay;
      }
      const head = `<thead><tr><th class="tt-grid-corner" scope="col">节次</th>${Array.from({ length: daysCount }, (_, i) => `<th scope="col" class="tt-grid-day${today === i + 1 ? ' is-today' : ''}" data-tt-grid-day="${i + 1}"${today === i + 1 ? ' aria-current="date"' : ''}>周${DAY_NAMES[i]}</th>`).join('')}</tr></thead>`;
      let body = '';
      blocks.forEach((b, r) => {
        let row = `<tr><th class="tt-grid-time" scope="row" data-tt-grid-block="${r}" title="${esc(b.start)}–${esc(b.end)}"><b>${esc(b.label)}</b><span>${esc(b.start)}</span><span>${esc(b.end)}</span></th>`;
        for (let d = 1; d <= daysCount; d += 1) {
          const layout = layouts[d - 1];
          if (layout.covered[r]) continue;
          const cell = layout.cells[r];
          if (!cell) { row += `<td class="tt-grid-cell" data-tt-cell="${d}-${r}"></td>`; continue; }
          row += `<td class="tt-grid-cell" data-tt-cell="${d}-${r}" rowspan="${cell.span}">${cell.courses.map((x) => gridCardHtml(x.c, w)).join('')}</td>`;
        }
        row += '</tr>';
        body += row;
      });
      const scope = w != null ? `第 ${w} 周` : (semester ? '全部周' : '全部课程');
      const sub = semester ? ` · ${semester.name}` : '';
      const hint = !semester
        ? '还没设置学期：先按全部周显示，设置学期后可以按周切换。'
        : (w == null ? '当前是全部周：同一格会叠放不同周次的课，卡片上标着周次。' : '点课程卡片看这门课的知识；改课、删课在下面的「课程明细」。');
      const extraHtml = extras.length
        ? `<div class="tt-grid-extra"><b>其他时段 · ${extras.length} 门</b><p class="tt-hint">这些课的时间不在默认作息里，没有放进上面的格子。</p><div class="tt-grid-extralist">${extras.map((c) => `<button type="button" class="tt-extra tt-tone-${gridTone(c.course)}" data-tt-open="${esc(c.id)}"><b>${esc(c.course)}</b><span>周${DAY_NAMES[c.weekday - 1]} ${esc(c.startTime)}–${esc(c.endTime)}${c.location ? ' · ' + esc(c.location) : ''}</span></button>`).join('')}</div></div>`
        : '';
      return `<div class="tt-grid" data-tt-grid>
        <div class="tt-grid-head"><div><b>周课表</b><span>${esc(scope)}${esc(sub)}</span></div><span class="tt-grid-count">${list.length} 门课</span></div>
        <div class="tt-grid-wrap"><table class="tt-grid-table" aria-label="周课表">${head}<tbody>${body}</tbody></table></div>
        <p class="tt-grid-hint">${esc(hint)}</p>
        ${extraHtml}
      </div>`;
    }

    function render() {
      const { w, list } = visibleCourses();
      const grid = list.length ? weekGridHtml(list, w) : '';
      const rows = list.length ? list.map((c) => rowHtml(c)).join('') : emptyHtml(w);
      const detail = list.length
        ? `<div class="tt-listtools"><button type="button" class="tt-secondary tt-mini" data-tt-list-toggle aria-expanded="${listOpen}" aria-controls="${listId}">${listOpen ? '收起课程明细' : '课程明细 · 改 / 删'}</button><span>共 ${list.length} 条 · 展开后可修改或删除</span></div>
           <div class="tt-courselist${listOpen ? '' : ' tt-hidden'}" id="${listId}" data-tt-list>${rows}</div>`
        : emptyHtml(w);
      const undo = lastImport
        ? `<div class="tt-undo-row"><span>${esc(lastImport.note || '刚应用了上一次导入。')}</span><button type="button" class="tt-undo" data-tt-undo>撤销刚才那次导入</button></div>`
        : '';
      root.innerHTML = `<div class="tt-shell">
        <input type="file" data-tt-file accept=".csv,.xlsx,.json,.ics,.ical,.html,.htm,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/json,text/calendar,text/html,text/plain" hidden>
        <input type="file" data-tt-camera accept="image/*" capture="environment" hidden>
        <input type="file" data-tt-image accept="image/*" hidden>
        ${heroHtml()}
        ${importOpen ? importPanelHtml() : ''}
        ${draft ? previewHtml() : ''}
        ${semesterBarHtml()}
        <div class="tt-card">
          <div class="tt-section-head"><b>我的课程 · ${list.length} 个时段</b><div class="tt-actions"><button type="button" class="tt-secondary" data-tt-formtoggle>${formOpen ? '收起' : '手动加一节'}</button><button type="button" class="tt-secondary" data-tt-export${courses.length ? '' : ' disabled'}>导出 JSON</button></div></div>
          ${grid}
          ${detail}
        </div>
        ${formOpen ? formHtml() : ''}
        ${message ? `<p class="tt-message" role="status">${esc(message)}</p>` : ''}
        ${undo}
        <p class="tt-foot">支持 CSV / XLSX / JSON / ICS / HTML 表格文件、拍课表或选图片、粘贴文本或网页表格、课程表链接。课表只保存在本机；点某一门课，可以直接去看它的知识点。</p>
      </div>`;
    }

    function syncDraftFromDom() {
      if (!draft) return;
      draft.rows.forEach((row, idx) => {
        const el = root.querySelector('.tt-draft[data-idx="' + idx + '"]');
        if (!el) return;
        const check = el.querySelector('[data-tt-row-include]');
        if (check) row.include = !!check.checked;
        const get = (name) => {
          const f = el.querySelector('[data-field="' + name + '"]');
          return f ? f.value : (row.input && row.input[name] != null ? row.input[name] : '');
        };
        const input = {
          course: get('course').trim(),
          weekday: get('weekday'),
          startTime: get('startTime').trim(),
          endTime: get('endTime').trim(),
          location: get('location').trim(),
          weeksText: get('weeksText').trim(),
          teacher: get('teacher').trim(),
        };
        const n = P.normalize(input, row.origin || 'import');
        row.input = input;
        row.ok = n.ok === true;
        row.errors = n.ok ? [] : n.errors.slice();
        row.norm = n.ok ? n : null;
      });
    }

    function refreshDraftUi(idx) {
      if (!draft) return;
      const row = draft.rows[idx];
      if (!row) return;
      const m = previewModel();
      const el = root.querySelector('.tt-draft[data-idx="' + idx + '"]');
      if (el) {
        const st = draftStatus(row, m.statusByNorm.get(row.norm));
        const chip = el.querySelector('.tt-status');
        if (chip) {
          chip.className = 'tt-status tt-status-' + st.key;
          chip.textContent = st.text;
        }
        el.classList.toggle('tt-draft-bad', !row.ok);
        el.classList.toggle('tt-draft-off', !row.include);
        const err = row.errors && row.errors.length ? row.errors.join('；') : '';
        const note = row.note || '';
        let msgEl = el.querySelector('.tt-row-msg');
        if (err || note) {
          if (!msgEl) {
            msgEl = document.createElement('p');
            msgEl.className = 'tt-row-msg';
            const raw = el.querySelector('.tt-raw');
            if (raw) el.insertBefore(msgEl, raw); else el.appendChild(msgEl);
          }
          msgEl.innerHTML = '';
          if (err) {
            const s = document.createElement('span');
            s.className = 'tt-row-err';
            s.textContent = err;
            msgEl.appendChild(s);
          }
          if (err && note) msgEl.appendChild(document.createTextNode(' · '));
          if (note) {
            const s = document.createElement('span');
            s.className = 'tt-row-note';
            s.textContent = note;
            msgEl.appendChild(s);
          }
        } else if (msgEl) {
          msgEl.remove();
        }
      }
      const summary = root.querySelector('[data-tt-preview-summary]');
      if (summary) summary.textContent = summaryText(m);
    }

    function beginDraft(next) {
      const hasSource = !!(next && (next.sourceText || (next.skippedLines && next.skippedLines.length)));
      if (!next || !Array.isArray(next.rows) || (!next.rows.length && !hasSource)) {
        const why = next && Array.isArray(next.warnings) && next.warnings.length ? next.warnings.join('；') : '没从这份内容里读到课程。';
        message = why + ' 可以按「课程名,星期,开始时间,结束时间,地点」每行一条再试，或换成表格文件。';
        render();
        return false;
      }
      draft = next;
      draft.mode = 'merge';
      importMode = 'merge';
      importOpen = false;
      editingId = null;
      editInput = null;
      pasted = null;
      pasteText = '';
      linkText = '';
      busy = false;
      aiBusy = false;
      aiPrevious = null;
      aiError = '';
      message = next.rows.length ? '' : '没自动认出课程；识别原文留在预览里，可以逐行点「加入草稿」，或让 AI 辅助整理。';
      render();
      return true;
    }

    function pasteImport() {
      if (busy) return;
      const box = root.querySelector('[data-tt-pastebox]');
      if (box) pasteText = box.value;
      let text = String(pasteText || '');
      if (!text.trim() && pasted && pasted.text) text = String(pasted.text);
      if (!text.trim() && !(pasted && pasted.files && pasted.files.length)) {
        message = '粘贴框是空的。先把课表文本或网页表格粘进去。';
        render();
        return;
      }
      if (!text.trim() && pasted && pasted.files && pasted.files.length) {
        const file = pasted.files[0];
        const kind = fileKind(file.name || '', file.type || '');
        if (kind === 'image') { importImageFile(file); return; }
        if (kind === 'xlsx') { importXlsxFile(file); return; }
        message = '剪贴板里的文件格式不支持直接粘贴；请先存成文件，再用「选文件」导入。';
        render();
        return;
      }
      let d;
      const html = pasted && pasted.html ? String(pasted.html) : '';
      const sameAsPasted = pasted && (pasted.text == null || pasted.text.trim() === text.trim());
      if (html && /<table\b/i.test(html) && sameAsPasted) {
        d = P.parseAuto(html, { kind: 'html', label: '粘贴的网页表格', semester });
      } else {
        d = P.parseAuto(text, { label: '粘贴的内容', semester });
      }
      beginDraft(d);
    }

    function addSourceLine(idx) {
      if (!draft || !Array.isArray(draft.skippedLines)) return;
      const line = draft.skippedLines[idx];
      if (!line) return;
      let fresh = [];
      try {
        fresh = P.fromText(String(line.text || ''), { kind: 'image', label: '原文补行' }).rows || [];
      } catch (e) { fresh = []; }
      if (!fresh.length) {
        const row = P.makeDraftRow({}, 'image', '原文第 ' + (line.line || (idx + 1)) + ' 行', String(line.text || ''));
        row.note = '从原文加入，请补全';
        fresh = [row];
      } else {
        fresh.forEach((r, i) => {
          r.ref = '原文第 ' + (line.line || (idx + 1)) + ' 行' + (fresh.length > 1 ? ' · ' + (i + 1) : '');
          r.origin = 'image';
          r.include = true;
        });
      }
      const start = draft.rows.length;
      fresh.forEach((r) => draft.rows.push(r));
      draft.skippedLines.splice(idx, 1);
      message = '已把原文第 ' + (line.line || (idx + 1)) + ' 行加入草稿；请核对课程、星期和时间。';
      render();
      const el = root.querySelector('.tt-draft[data-idx="' + start + '"]');
      if (el) {
        if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        const inputs = Array.from(el.querySelectorAll('input[data-field], select[data-field]'));
        const empty = inputs.find((x) => !String(x.value || '').trim());
        const target = empty || inputs[0];
        if (target) target.focus();
      }
    }

    function askAiDraft(before) {
      const label = (before && before.source && before.source.label) || '课表图片';
      return fetch(apiUrl('/api/parse-timetable'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: String((before && before.sourceText) || '') }),
      }).then((res) => res.json().catch(() => null).then((data) => {
        if (!res.ok || !data || data.ok !== true || !Array.isArray(data.rows)) {
          const why = data && (data.error || data.message) ? String(data.error || data.message) : ('本机服务返回 ' + res.status);
          throw new Error(why.replace(/[。；;]+$/, ''));
        }
        if (!data.rows.length) throw new Error('AI 也没能从这段文字里理出课程');
        const next = P.fromJson(JSON.stringify(data.rows), { label: 'AI 整理 · ' + label });
        if (!next || !next.rows || !next.rows.length) throw new Error('AI 返回的内容没排出课程');
        next.source = { kind: 'image', label: 'AI 整理 · ' + label };
        next.sourceText = before.sourceText;
        next.skippedLines = Array.isArray(before.skippedLines) ? before.skippedLines.slice() : [];
        next.semester = before.semester || null;
        next.warnings = ['AI 按识别文字整理，可能漏读或认错；请核对，写入后仍可逐行修改或撤销。'];
        if (data.notes) next.warnings.push(String(data.notes).slice(0, 500));
        return next;
      })).catch((e) => {
        const why = String((e && e.message) || e || '');
        if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(why)) {
          throw new Error('连不上本机问答服务（' + (typeof location !== 'undefined' && location.protocol === 'file:' ? 'http://127.0.0.1:8791' : '当前本机服务') + '）');
        }
        throw e;
      });
    }

    function runAiParse() {
      if (!draft || !draft.sourceText || aiBusy) return;
      syncDraftFromDom();
      const before = draft;
      aiBusy = true;
      aiError = '';
      message = '';
      render();
      askAiDraft(before).then((next) => {
        aiBusy = false;
        aiPrevious = before;
        draft = next;
        importMode = 'merge';
        draft.mode = 'merge';
        aiError = '';
        message = 'AI 已重新理出 ' + next.rows.length + ' 条，仍要逐行核对；不对可以恢复本机识别结果。';
        render();
      }).catch((e) => {
        aiBusy = false;
        aiError = 'AI 整理没成功：' + String((e && e.message) || e).replace(/[。；;]+$/, '') + '。识别原文还在下面，可以先逐行补。';
        render();
      });
    }

    function doLinkImport() {
      if (busy) return;
      const input = root.querySelector('[data-tt-link-input]');
      if (input) linkText = input.value;
      const url = String(linkText || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        message = '链接要以 http:// 或 https:// 开头。';
        render();
        return;
      }
      busy = true;
      message = '正在从链接读取：' + url + ' …';
      render();
      fetch(apiUrl('/api/fetch-timetable'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      }).then((res) => res.json().catch(() => null).then((data) => ({ res, data }))).then(({ res, data }) => {
        busy = false;
        if (!res.ok || !data || data.ok !== true) {
          let why = data && (data.error || data.message || data.detail) ? String(data.error || data.message || data.detail) : ('本机服务返回 ' + res.status);
          why = why.replace(/[。；;]+$/, '');
          message = '链接没读成：' + why + '；需要登录的教务系统，请直接复制页面内容粘贴导入。';
          render();
          return;
        }
        const finalUrl = data.url || url;
        const kind = fileKind(finalUrl, data.contentType || '');
        let d;
        try {
          d = P.parseAuto(String(data.text || ''), { kind, contentType: data.contentType || '', label: finalUrl, semester });
        } catch (e) {
          message = '链接内容解析失败：' + ((e && e.message) || String(e));
          render();
          return;
        }
        beginDraft(d);
      }).catch(() => {
        busy = false;
        message = '链接读取需要页面从本机服务打开（默认 http://127.0.0.1:8791）并且网络可达；也可以把网页内容复制到粘贴框。';
        render();
      });
    }

    function readFormValues(scope, map) {
      const out = {};
      Object.keys(map).forEach((field) => {
        const el = scope ? scope.querySelector('[name="' + map[field] + '"]') : null;
        out[field] = el ? String(el.value) : '';
      });
      return out;
    }

    function addFromForm() {
      const f = root.querySelector('[data-tt-form]');
      if (!f) return;
      const raw = readFormValues(f, { course: 'course', weekday: 'weekday', startTime: 'startTime', endTime: 'endTime', location: 'location', weeksText: 'weeksText', teacher: 'teacher' });
      Object.keys(raw).forEach((k) => { raw[k] = raw[k].trim(); });
      const n = P.normalize(raw, 'manual');
      if (!n.ok) {
        message = '还没加进去：' + n.errors.join('；');
        render();
        return;
      }
      if (courses.some((c) => P.key(c) === P.key(n))) {
        message = '这节课已经在课程表里；要改地点、教师或周次，点那一行的「改」。';
        render();
        return;
      }
      const item = { ...n, id: uid(), origin: 'manual', createdAt: Date.now() };
      courses.push(item);
      sortCourses();
      lastImport = null;
      const ok = save({ type: 'add', id: item.id });
      if (ok) message = '已加入课程表';
      render();
    }

    function readEditForm() {
      const f = root.querySelector('[data-tt-edit-form]');
      if (!f) return null;
      const raw = readFormValues(f, { course: 'editCourse', weekday: 'editWeekday', startTime: 'editStart', endTime: 'editEnd', location: 'editLocation', weeksText: 'editWeeks', teacher: 'editTeacher' });
      Object.keys(raw).forEach((k) => { raw[k] = raw[k].trim(); });
      return { raw, norm: P.normalize(raw, 'manual') };
    }

    function readSemesterForm() {
      const f = root.querySelector('[data-tt-semester-form]');
      if (!f) return { name: '', startDate: '', totalWeeks: 20 };
      const raw = readFormValues(f, { name: 'semName', startDate: 'semStart', totalWeeks: 'semTotal' });
      return { name: raw.name.trim(), startDate: raw.startDate.trim(), totalWeeks: raw.totalWeeks.trim() };
    }

    function changeWeek(action) {
      if (!semester) return;
      const w = effectiveWeek();
      if (action === 'today') weekView = undefined;
      else if (action === 'all') weekView = null;
      else if (action === 'prev' || action === 'next') {
        const base = w != null ? w : (weekView === null ? null : autoWeek());
        if (base == null) return;
        const next = action === 'prev' ? base - 1 : base + 1;
        if (next < 1 || next > semester.totalWeeks) return;
        weekView = next;
      } else return;
      render();
    }

    function undoLastImport() {
      if (!lastImport) return;
      const li = lastImport;
      if (li.mode === 'replace') {
        courses = (li.replacedCourses || []).map(copyCourse);
      } else if (li.mode === 'merge') {
        const added = new Set(li.addedIds || []);
        courses = courses.filter((c) => !added.has(c.id));
        (li.updatedBefore || []).forEach((before) => {
          const cur = courses.find((c) => c.id === before.id);
          if (cur) { cur.location = before.location; cur.teacher = before.teacher; }
        });
      }
      if (li.semesterTouched) { semester = li.semesterBefore || null; weekView = undefined; }
      lastImport = null;
      editingId = null;
      editInput = null;
      draft = null;
      sortCourses();
      const ok = save({ type: 'undo', mode: li.mode });
      if (ok) message = '已撤销刚才那次导入。';
      render();
    }

    function clearImportState() {
      draft = null;
      importMode = 'merge';
      importOpen = false;
      aiBusy = false;
      aiPrevious = null;
      aiError = '';
      pasted = null;
      pasteText = '';
      linkText = '';
      editingId = null;
      editInput = null;
      semesterOpen = false;
      semesterInput = null;
    }

    function applyImportRows(norms, mode, semesterArg, successMessage) {
      const now = Date.now();
      const list = Array.isArray(norms) ? norms.filter(Boolean) : [];
      const plan = P.planImport(courses, list, mode);
      const prevSemester = semester;
      const nextSemester = semesterArg || null;
      const semesterTouched = !!(nextSemester && JSON.stringify(nextSemester) !== JSON.stringify(semester));
      if (semesterTouched) {
        semester = nextSemester;
        weekView = undefined;
      }
      let nextCourses = courses;
      let addedIds = [];
      let updatedBefore = [];
      let replacedCourses = null;
      let note = '';
      if (mode === 'replace') {
        replacedCourses = courses.map(copyCourse);
        const items = plan.adds.map((n) => ({ ...n, id: uid(), origin: 'import', createdAt: now }));
        nextCourses = items;
        addedIds = items.map((c) => c.id);
        note = '刚用导入的课表替换了原来的 ' + replacedCourses.length + ' 条，现在是 ' + items.length + ' 条';
        if (plan.duplicates.length) note += '；这份内容里重复 ' + plan.duplicates.length + ' 条（已跳过）';
        note += '。';
      } else {
        const beforeByKey = new Map(courses.map((c) => [P.key(c), c]));
        plan.updates.forEach((u) => {
          const cur = beforeByKey.get(P.key(u.after)) || u.before;
          updatedBefore.push(copyCourse(cur));
          cur.location = u.after.location;
          cur.teacher = u.after.teacher;
        });
        const items = plan.adds.map((n) => ({ ...n, id: uid(), origin: 'import', createdAt: now }));
        if (items.length) nextCourses = courses.concat(items);
        addedIds = items.map((c) => c.id);
        const bits = [];
        if (items.length) bits.push('新增 ' + items.length + ' 条');
        if (updatedBefore.length) bits.push('更新 ' + updatedBefore.length + ' 条');
        if (plan.same.length) bits.push('已在课表里 ' + plan.same.length + ' 条（未重复加入）');
        if (plan.duplicates.length) bits.push('这份内容里重复 ' + plan.duplicates.length + ' 条（已跳过）');
        if (!bits.length) bits.push('没有新课程');
        note = '刚导入：' + bits.join('、') + '。';
      }
      if (semesterTouched) note += ' 已采用学期「' + semester.name + '」。';
      const changed = mode === 'replace' || addedIds.length > 0 || updatedBefore.length > 0 || semesterTouched;
      if (!changed) {
        lastImport = null;
        message = note;
        return { changed: false, ok: false, note };
      }
      courses = nextCourses;
      sortCourses();
      lastImport = {
        mode,
        addedIds,
        updatedBefore,
        replacedCourses,
        semesterBefore: prevSemester,
        semesterTouched,
        note: note.replace(/\s+/g, ' ').trim(),
      };
      const ok = save({ type: 'import', mode, added: addedIds.length, updated: updatedBefore.length, replaced: mode === 'replace' ? (replacedCourses ? replacedCourses.length : 0) : 0, semester: semesterTouched });
      if (ok) message = successMessage == null ? '' : String(successMessage);
      return { changed: true, ok, note };
    }

    function confirmImport() {
      if (!draft) return;
      syncDraftFromDom();
      const included = draft.rows.filter((r) => r.include);
      if (!included.length) {
        message = '没有勾选任何课程。';
        render();
        return;
      }
      const invalid = included.filter((r) => !r.ok);
      if (invalid.length) {
        message = '还有 ' + invalid.length + ' 行没填对：' + invalid[0].errors.join('；') + (invalid.length > 1 ? ' 等' : '') + '。改好或取消勾选后再导入。';
        render();
        return;
      }
      const res = applyImportRows(included.map((r) => r.norm), importMode, draft.semester || null, '');
      clearImportState();
      if (!res.changed) message = res.note;
      render();
    }

    function onClick(ev) {
      const t = ev.target.closest ? ev.target.closest('button, [data-tt-open]') : null;
      if (!t || !root.contains(t)) return;
      if (t.hasAttribute('data-tt-open')) {
        const id = t.getAttribute('data-tt-open');
        const course = courses.find((c) => c.id === id);
        if (course && typeof opts.onOpen === 'function') {
          try { opts.onOpen(copyCourse(course)); }
          catch (e) { message = '打不开这门课的知识：' + String((e && e.message) || e); render(); }
        }
        return;
      }
      if (t.disabled === true) return;
      if (t.hasAttribute('data-tt-import')) { importOpen = !importOpen; render(); return; }
      if (t.hasAttribute('data-tt-import-close')) { importOpen = false; render(); return; }
      if (t.hasAttribute('data-tt-pick-file')) { const input = root.querySelector('[data-tt-file]'); if (input && !busy) input.click(); return; }
      if (t.hasAttribute('data-tt-pick-camera')) { const input = root.querySelector('[data-tt-camera]'); if (input && !busy) input.click(); return; }
      if (t.hasAttribute('data-tt-pick-image')) { const input = root.querySelector('[data-tt-image]'); if (input && !busy) input.click(); return; }
      if (t.hasAttribute('data-tt-template')) { downloadTemplate(); return; }
      if (t.hasAttribute('data-tt-paste-read')) { pasteImport(); return; }
      if (t.hasAttribute('data-tt-link-go')) { doLinkImport(); return; }
      if (t.hasAttribute('data-tt-source-add')) { addSourceLine(Number(t.getAttribute('data-tt-source-add'))); return; }
      if (t.hasAttribute('data-tt-ai-parse')) { runAiParse(); return; }
      if (t.hasAttribute('data-tt-ai-restore')) {
        if (!aiPrevious) return;
        draft = aiPrevious;
        aiPrevious = null;
        aiBusy = false;
        aiError = '';
        message = '已恢复本机识别结果。';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-formtoggle')) { formOpen = !formOpen; message = ''; render(); return; }
      if (t.hasAttribute('data-tt-list-toggle')) { listOpen = !listOpen; render(); return; }
      if (t.hasAttribute('data-tt-export')) {
        const json = JSON.stringify(envelope(courses, semester), null, 2);
        try {
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'shike-timetable.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 0);
        } catch (e) { message = '导出失败：' + ((e && e.message) || '浏览器不支持下载'); render(); }
        return;
      }
      if (t.hasAttribute('data-tt-add')) { addFromForm(); return; }
      if (t.hasAttribute('data-tt-confirm')) { confirmImport(); return; }
      if (t.hasAttribute('data-tt-cancel')) {
        draft = null;
        importMode = 'merge';
        pasted = null;
        pasteText = '';
        linkText = '';
        aiBusy = false;
        aiPrevious = null;
        aiError = '';
        message = '';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-delete')) {
        const id = t.getAttribute('data-tt-delete');
        const before = courses.length;
        courses = courses.filter((c) => c.id !== id);
        if (courses.length === before) return;
        lastImport = null;
        if (editingId === id) { editingId = null; editInput = null; }
        const ok = save({ type: 'delete', id });
        message = '';
        if (ok) message = '已删除这节课。';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-edit')) {
        editingId = t.getAttribute('data-tt-edit');
        editInput = null;
        listOpen = true;
        message = '';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-edit-cancel')) {
        editingId = null;
        editInput = null;
        message = '';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-edit-save')) {
        const c = courses.find((x) => x.id === editingId);
        const form = readEditForm();
        if (!c || !form) { editingId = null; editInput = null; render(); return; }
        if (!form.norm.ok) {
          editInput = form.raw;
          message = '还没保存：' + form.norm.errors.join('；');
          render();
          return;
        }
        if (courses.some((x) => x.id !== c.id && P.key(x) === P.key(form.norm))) {
          editInput = form.raw;
          message = '还没保存：改完和另一门课重复了（同一课程、时间、周次）。';
          render();
          return;
        }
        c.course = form.norm.course;
        c.weekday = form.norm.weekday;
        c.startTime = form.norm.startTime;
        c.endTime = form.norm.endTime;
        c.location = form.norm.location;
        c.teacher = form.norm.teacher;
        c.weeks = form.norm.weeks;
        sortCourses();
        editingId = null;
        editInput = null;
        lastImport = null;
        const ok = save({ type: 'edit', id: c.id });
        message = '';
        if (ok) message = '已更新这节课。';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-semester-edit')) {
        semesterOpen = true;
        semesterInput = semester ? { name: semester.name, startDate: semester.startDate, totalWeeks: semester.totalWeeks } : { name: '', startDate: '', totalWeeks: 20 };
        render();
        return;
      }
      if (t.hasAttribute('data-tt-semester-cancel')) {
        semesterOpen = false;
        semesterInput = null;
        render();
        return;
      }
      if (t.hasAttribute('data-tt-semester-save')) {
        const raw = readSemesterForm();
        const r = P.normalizeSemester(raw);
        if (!r.ok) {
          semesterInput = raw;
          message = '学期没保存：' + r.errors.join('；');
          render();
          return;
        }
        semester = r.semester;
        semesterOpen = false;
        semesterInput = null;
        weekView = undefined;
        lastImport = null;
        const ok = save({ type: 'semester' });
        message = '';
        if (ok) message = '已保存学期「' + semester.name + '」。';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-semester-clear')) {
        semester = null;
        weekView = undefined;
        semesterOpen = false;
        semesterInput = null;
        lastImport = null;
        const ok = save({ type: 'semester', cleared: true });
        message = '';
        if (ok) message = '已清除学期设置（课程保留）。';
        render();
        return;
      }
      if (t.hasAttribute('data-tt-week')) { changeWeek(t.getAttribute('data-tt-week')); return; }
      if (t.hasAttribute('data-tt-undo')) { undoLastImport(); return; }
    }

    function setBusy(text) {
      busy = true;
      message = text;
      render();
    }

    function clearBusy() {
      busy = false;
    }

    function imageNeedsAi(d) {
      if (!d || !String(d.sourceText || '').trim()) return false;
      const rows = d.rows || [];
      if (!rows.length) return true;
      if (rows.some((r) => !r.ok)) return true;
      if (rows.some((r) => !(r.input && String(r.input.location || '').trim()))) return true;
      const skipped = Array.isArray(d.skippedLines) ? d.skippedLines : [];
      if (skipped.some((s) => /(?:周|星期)[一二三四五六日天1-7]/.test(s.text || '') && (/\d{1,2}[:：]\d{2}\s*[-~—–至到]\s*\d{1,2}[:：]\d{2}/.test(s.text || '') || /(?:第\s*)?\d{1,2}\s*(?:[-~—–至到]\s*\d{1,2}\s*)?节/.test(s.text || '')))) return true;
      return false;
    }

    async function finishImageDraft(local) {
      let finalDraft = local;
      let usedAi = false;
      let aiProblem = '';
      let keptLocal = 0;
      if (imageNeedsAi(local)) {
        message = '本机已读出文字，正在让 AI 自动补全并直接生成课表…';
        render();
        try {
          const next = await askAiDraft(local);
          const nextOk = next.rows.filter((r) => r.ok);
          const localOk = local.rows.filter((r) => r.ok);
          if (nextOk.length) {
            finalDraft = next;
            usedAi = true;
            // AI 偶尔会漏掉本机已经读出来、且没缺字段的课。按「课程名 + 星期」看覆盖，
            // AI 返回的完整行比本机少时，把漏掉的本地有效行补回，避免直接生成时丢课。
            if (nextOk.length < localOk.length) {
              const covered = new Set(nextOk.map((r) => String(r.norm.course || '').toLowerCase() + '|' + r.norm.weekday));
              const missing = localOk.filter((r) => !covered.has(String(r.norm.course || '').toLowerCase() + '|' + r.norm.weekday));
              if (missing.length) {
                keptLocal = missing.length;
                finalDraft = {
                  ...next,
                  rows: next.rows.concat(missing.map((r) => ({
                    ...r,
                    note: ((r.note || '') + ' AI 结果里没有这一门，已保留本机识别。').trim(),
                  }))),
                };
              }
            }
          } else {
            aiProblem = 'AI 返回的内容没填齐';
          }
        } catch (e) {
          aiProblem = String((e && e.message) || e).replace(/[。；;]+$/, '');
        }
      }
      let validRows = finalDraft.rows.filter((r) => r.ok).map((r) => r.norm);
      if (!validRows.length && finalDraft !== local) {
        aiProblem = aiProblem || 'AI 结果没填齐';
        finalDraft = local;
      }
      if (!validRows.length) {
        validRows = finalDraft.rows.filter((r) => r.ok).map((r) => r.norm);
        if (!validRows.length) {
          clearImportState();
          busy = false;
          draft = finalDraft;
          draft.rows.forEach((r) => { r.include = true; });
          draft.mode = 'merge';
          importMode = 'merge';
          aiError = aiProblem ? 'AI 自动补全没成功：' + aiProblem + '。下面保留本机识别结果，可以逐行补或再点 AI。' : '';
          message = aiError || '图片里没认出能直接导入的课程；原文在下面，可以逐行补或让 AI 再整理。';
          render();
          return false;
        }
      }
      const invalidRows = finalDraft.rows.filter((r) => !r.ok);
      const res = applyImportRows(validRows, 'merge', finalDraft.semester || null, '');
      clearImportState();
      busy = false;
      if (invalidRows.length) {
        draft = { ...finalDraft, rows: invalidRows };
        draft.rows.forEach((r) => { r.include = true; });
        draft.mode = 'merge';
        importMode = 'merge';
        aiPrevious = null;
        aiError = '';
      }
      if (!res.changed) {
        message = res.note + (invalidRows.length ? ' 还有 ' + invalidRows.length + ' 行没填齐，留在预览里。' : '');
        render();
        return false;
      }
      if (!res.ok) {
        render();
        return false;
      }
      const detail = res.note.replace(/^刚导入：/, '').replace(/。$/, '');
      let msg = usedAi ? 'AI 已自动补全并直接生成课表' : '已按识别结果直接生成课表';
      if (detail) msg += '：' + detail;
      if (keptLocal) msg += '；AI 少返回了 ' + keptLocal + ' 门，已保留本机读到的行';
      if (aiProblem) msg += '。AI 这次没成功（' + aiProblem + '），已先用本机识别结果';
      if (invalidRows.length) msg += '；还有 ' + invalidRows.length + ' 行没读全，留在预览里，可以点 AI 再整理或手动补';
      message = msg + '。';
      render();
      return true;
    }

    function importImageFile(file) {
      if (busy) return Promise.resolve(false);
      const R = global.ShikeRecog;
      if (!R || typeof R.ocrBlob !== 'function') {
        message = '图片识别组件没加载起来；请刷新页面重试，或把课表文字粘贴进来。';
        render();
        return Promise.resolve(false);
      }
      if (typeof file.size === 'number' && file.size > MAX_IMAGE_BYTES) {
        message = '图片超过 12 MB，请先裁剪或压小一点再识别。';
        render();
        return Promise.resolve(false);
      }
      const label = file.name || '课表图片';
      setBusy('正在本机识别图片：' + label + ' …（第一次要加载识别模型，会慢一点）');
      let lastPct = -1;
      return R.ocrBlob(file, (m) => {
        if (!m || !busy) return;
        const pct = Math.round((Number(m.progress) || 0) * 100);
        if (m.status === 'recognizing text' && pct !== lastPct && pct % 10 === 0) {
          lastPct = pct;
          message = '正在本机识别图片：' + label + ' … ' + pct + '%';
          const el = root.querySelector('.tt-message');
          if (el) el.textContent = message;
        }
      }).then((ocr) => {
        let local;
        try {
          local = P.fromOcr(ocr, { label, semester });
        } catch (e) {
          clearBusy();
          message = '图片内容解析失败：' + ((e && e.message) || String(e));
          render();
          return false;
        }
        return finishImageDraft(local);
      }).catch((e) => {
        clearBusy();
        message = '图片识别失败：' + ((e && e.message) || String(e)) + '。可以把课表文字粘贴进来，或手动添加。';
        render();
        return false;
      });
    }

    function importXlsxFile(file) {
      if (busy) return Promise.resolve(false);
      const R = global.ShikeRecog;
      if (!R || typeof R.xlsxSheets !== 'function') {
        message = 'Excel 读取组件没加载起来；请刷新页面重试，或另存为 CSV 再导入。';
        render();
        return Promise.resolve(false);
      }
      const label = file.name || 'Excel 工作簿';
      setBusy('正在读取 Excel：' + label + ' …');
      return R.xlsxSheets(file).then((book) => {
        clearBusy();
        let d;
        try {
          d = P.fromXlsx(book && book.sheets, { label });
        } catch (e) {
          message = 'Excel 内容解析失败：' + ((e && e.message) || String(e));
          render();
          return false;
        }
        return beginDraft(d);
      }).catch((e) => {
        clearBusy();
        message = 'Excel 读不了：' + ((e && e.message) || String(e)) + '。可以另存为 CSV 再导入。';
        render();
        return false;
      });
    }

    function downloadTemplate() {
      const lines = [
        '课程名称,星期,开始时间,结束时间,地点,周次,教师',
        '高等数学,周一,08:00,09:40,A101,1-16周,张老师',
        '大学英语,周三,10:00,11:40,B203,1-16周,李老师',
      ];
      const csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
      try {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'shike-timetable-template.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
        message = '模板已下载：按表头填好每行一门课，再用「选文件」导入。';
      } catch (e) {
        message = '模板下载失败：' + ((e && e.message) || '浏览器不支持下载');
      }
      render();
    }

    function onFile(input) {
      if (busy) return Promise.resolve(false);
      const target = input && input.target ? input.target : null;
      const file = target ? (target.files && target.files[0]) : (input && typeof input.text === 'function' ? input : null);
      if (target && target.value != null) target.value = '';
      if (!file) return Promise.resolve(false);
      const kind = fileKind(file.name || '', file.type || '');
      if (kind === 'image') return importImageFile(file);
      if (kind === 'xlsx') return importXlsxFile(file);
      if (typeof file.size === 'number' && file.size > MAX_FILE_BYTES) {
        message = '文件超过 3 MB，导入前请精简一下。';
        render();
        return Promise.resolve(false);
      }
      return file.text().then((text) => {
        const d = P.parseAuto(text, { kind, contentType: file.type || '', label: file.name || '导入文件', semester });
        return beginDraft(d);
      }).catch((e) => {
        message = '文件读不了：' + ((e && e.message) || '不是 UTF-8 文本');
        render();
        return false;
      });
    }

    function onChange(ev) {
      const t = ev.target;
      if (!t || !t.matches) return;
      if (t.matches('[data-tt-file]')) { onFile(ev); return; }
      if (t.matches('[data-tt-camera], [data-tt-image]')) { onFile(ev); return; }
      if (t.matches('[data-tt-row-include]')) { syncDraftFromDom(); render(); return; }
      if (t.matches('[data-tt-mode]')) {
        syncDraftFromDom();
        importMode = t.value === 'replace' ? 'replace' : 'merge';
        if (draft) draft.mode = importMode;
        render();
        return;
      }
      if (t.closest && t.closest('.tt-draft')) { syncDraftFromDom(); render(); }
    }

    function onInput(ev) {
      const t = ev.target;
      if (!t) return;
      if (t.matches && t.matches('[data-tt-pastebox]')) { pasteText = t.value; return; }
      if (t.matches && t.matches('[data-tt-link-input]')) { linkText = t.value; return; }
      const drow = t.closest && t.closest('.tt-draft');
      if (drow) {
        syncDraftFromDom();
        const idx = Number(drow.getAttribute('data-idx'));
        if (!Number.isNaN(idx)) refreshDraftUi(idx);
      }
    }

    function onPaste(ev) {
      const t = ev.target;
      if (!t || !t.matches || !t.matches('[data-tt-pastebox]')) return;
      const cd = ev.clipboardData;
      if (!cd) return;
      let html = '';
      let text = '';
      try { html = cd.getData('text/html') || ''; text = cd.getData('text/plain') || ''; } catch (e) { /* 剪贴板读不到就按手动输入 */ }
      const files = [];
      try { if (cd.files) for (let i = 0; i < cd.files.length; i += 1) files.push(cd.files[i]); } catch (e) { /* ignore */ }
      if (!files.length && cd.items) {
        for (let i = 0; i < cd.items.length; i += 1) {
          const it = cd.items[i];
          if (it && it.kind === 'file' && typeof it.getAsFile === 'function') {
            const f = it.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      pasted = { html, text, files };
    }

    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    root.addEventListener('paste', onPaste);

    render();

    const api = {
      getCourses: () => courses.map(copyCourse),
      addCourse: (row) => {
        const n = P.normalize(row, 'api');
        if (!n.ok) return n;
        if (courses.some((c) => P.key(c) === P.key(n))) return { ok: false, added: 0, error: '这节课已经在课程表里' };
        const item = { ...n, id: uid(), origin: 'api', createdAt: Date.now() };
        courses.push(item);
        sortCourses();
        lastImport = null;
        const ok = save({ type: 'add', via: 'api' });
        if (ok) message = '已加入课程表';
        render();
        return { ok: true, added: 1, course: copyCourse(item) };
      },
      importFile: (input) => onFile(input),
      exportJSON: () => JSON.stringify(envelope(courses, semester), null, 2),
      destroy: () => {
        root.removeEventListener('click', onClick);
        root.removeEventListener('change', onChange);
        root.removeEventListener('input', onInput);
        root.removeEventListener('paste', onPaste);
        if (root.parentNode) root.parentNode.removeChild(root);
        if (active && active.api === api) active = null;
      },
    };
    active = { api, destroy: api.destroy };
    return api;
  }

  global.ShikeTimetable = { mount };
})(window);
