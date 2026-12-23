/**
 * 网页版界面：五个屏，与安卓端同一套五屏结构，视觉按参照图重做。
 * 规则：所有阈值/档位/文案口径都来自 js/core.js（SK.*），这里只负责画和点。
 * 状态先在本机浏览器（localStorage）存一份：刷新、关页、第二天再开都还在，
 * 不上传、不带录音原图（照片只留缩略图）。地址后加 ?reset=1 可回到演示初态。
 */
(function () {
  'use strict';

  const SK = window.SK;
  const DEMO = window.SHIKE_DEMO;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** 图标：<use> 引用 index.html 里的 symbol，颜色跟 currentColor 走 */
  const icon = (id, cls) => `<svg class="${cls || ''}" aria-hidden="true"><use href="#i-${id}"></use></svg>`;

  // ---------------------------------------------------------------- 状态

  /** 演示现场统一时钟：2026-12-10 08:00 开始，46 分钟后下课，再过 3 分钟（08:49）。 */
  function demoNowMs() {
    return DEMO.scene.startedAt + DEMO.scene.durationMs + 3 * 60 * 1000;
  }
  function fmtHHMM(ms) {
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function weekdayCN(ms) {
    return '周' + '日一二三四五六'[new Date(ms).getDay()];
  }
  const now0 = demoNowMs();

  /** 旧快照/旧备份里的往讲可能没有可搜索摘要：按讲次 id 补回内置索引。 */
  function mergeLectureDigests(list) {
    const byId = new Map((DEMO.lectures || []).map((l) => [l.id, l]));
    list.forEach((l) => {
      if (l && !Array.isArray(l.digest)) {
        const base = byId.get(l.id);
        if (base && Array.isArray(base.digest)) l.digest = base.digest.slice();
      }
    });
  }

  function initState() {
    const s = JSON.parse(JSON.stringify(DEMO));
    s.nowMs = now0;
    s.cards.forEach((c) => {
      c.dueMs = now0 + c.dueInMs;
      c.graded = null;
    });
    s.checklist.forEach((c) => {
      c.state = 'unknown'; // unknown | pass | fail | skip
      c.log = null;
    });
    s.network = 'weak';
    s.pendingOps = 3;
    s.railShown = 8;
    s.railLastTop = 0;
    s.handoffDone = false;
    s.handoffMode = 'export';
    s.handoffIn = '';
    s.handoffPreview = null;
    s.handoffAt = 0;
    s.log = []; // 决策日志：[{id, act, at}]
    s.todoDone = {};
    s.filter = 'all';
    s.knowledge = { filter: 'all', q: '', sort: 'ai' };
    s.tab = 'today';
    s.flipped = {};
    s.exported = null;
    // AI 导入：idle → scan → done。points 是整理出的重点，每处都带页号或秒数
    s.ingest = { phase: 'idle', src: 'all', step: 0, at: null, saved: false, demo: true, batchId: null, batchToken: 0, cancelNote: '', points: [], texts: [], plan: [], real: [] };

    // —— 二级页与偏好（搜索 / 课程库 / 报告 / 垃圾箱 / 设置）
    s.overlay = null;
    s.q = '';
    s.qKind = 'all';
    s.qFocus = false;
    s.ask = null;
    s.qa = { status: 'unknown', note: '' };
    s.openLecture = null;
    s.lectures = (DEMO.lectures || []).map((l) => ({ ...l }));
    s.lectures.forEach((l) => {
      if (l.state === 'live') l.date = weekdayCN(s.scene.startedAt) + ' ' + fmtHHMM(s.scene.startedAt);
    });
    s.trash = []; // 删掉的待确认条目：{id,title,kind,at}
    s.prefs = { theme: 'paper', fs: 'md', sound: true };
    s.backupAt = null;

    // —— 本机保存 / 首次引导 / 真实随手记（见 docs/review-response.md ①②③）
    s.seenGuide = false;
    s.guideStep = 0;
    s.savedAt = null;
    s.storeBroken = false;
    s.storeError = null; // { kind, title, detail, action }；坏 JSON / 配额 / 隐私模式都会在设置页说明
    s.storeBlocked = false; // 坏 JSON 不被自动保存覆盖，先让用户备份或清理
    s.notes = []; // 课上随手记的录音：{id, atMs, sec, peaks, text}
    s.explain = null; // 知识点「AI 说明」浮层：{ token, row, pending, a }
    s.timelineLimit = 8; // 时间轴先画 8 段，按「再看几段」再加
    s.checkLimit = 20; // 待确认先画 20 条
    s.askHistory = []; // 上一轮问答（追问时只带最近 2 轮）
    return s;
  }

  /** 时基随「提示音」偏好走：关了只到系统时间，这台机器上说的「约」就不是修辞 */
  function applyClockTier() {
    if (state.prefs.sound) {
      state.clock = { ...DEMO.clock };
    } else {
      state.clock = {
        conf: 0.5,
        tier: 'system',
        lagMs: 0,
        why: '提示音关了：时刻退回系统时间对齐，只能算「约」，误差可达 2 分钟（不是内核算错，是没有声学证据）。',
      };
    }
  }

  let state = initState();

  const tally = () => SK.tally(state.checklist);
  const due = () => SK.dueCards(state.cards, state.nowMs);

  /* ── 本机保存（评审 ①：刷新即失忆）─────────────────────────────
     只存「用户动过的东西」：待确认状态、复习盒与到期、待办勾选、删掉
     的条目、每次决策、讲次表、随手记的录音、拍下的缩略图、偏好。
     不存录音原声与原始照片 —— 和安卓端一样，那些不进这个包。 */
  const STORE = 'shike.web.v1';
  const TIMETABLE_STORE = 'shike.timetable.v2';
  const TIMETABLE_LEGACY_STORE = 'shike.timetable.v1';
  const ING_FILE_ACCEPT = 'image/*,audio/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.bmp,.gif,.avif,.m4a,.mp3,.wav,.aac,.ogg,.oga,.opus,.webm,.flac,.amr,.3gp,.3gpp,.wma,.aiff,.aif,.mka,.pdf,.ppt,.pptx,.doc,.docx';
  const ING_IMAGE_ACCEPT = 'image/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.bmp,.gif,.avif';
  const ING_AUDIO_ACCEPT = 'audio/*,.m4a,.mp3,.wav,.aac,.ogg,.oga,.opus,.webm,.flac,.amr,.3gp,.3gpp,.wma,.aiff,.aif,.mka';
  const ING_PPT_ACCEPT = '.ppt,.pptx,.pdf,.doc,.docx,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation';

  function clearTimetableStore() {
    try {
      localStorage.removeItem(TIMETABLE_STORE);
      localStorage.removeItem(TIMETABLE_LEGACY_STORE);
    } catch (e) { /* 隐私模式或存储不可用 */ }
  }

  /** 备份里的课表统一用 v2 壳；旧版备份是课程数组，读的时候补成同一个形状。 */
  function readTimetableForBackup() {
    try {
      const raw = localStorage.getItem(TIMETABLE_STORE) || localStorage.getItem(TIMETABLE_LEGACY_STORE);
      if (!raw) return { app: '拾课课程表', version: 2, semester: null, courses: [] };
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return { app: '拾课课程表', version: 2, semester: null, courses: data };
      if (data && typeof data === 'object') return data;
    } catch (e) { /* 损坏的课表不影响整份备份 */ }
    return { app: '拾课课程表', version: 2, semester: null, courses: [] };
  }

  function resetImportPicker() {
    const input = $('#ingFile');
    if (input) {
      input.accept = ING_FILE_ACCEPT;
      input.multiple = true;
    }
  }

  // 导入批次单独持有代次和取消信号；旧批次的回调只能丢弃，不能写共享 state。
  let ingestBatchController = null; // { batchId, token, controller }
  let ingestRunController = null; // { batchId, token, runId, controller }
  let ingestRunSerial = 0;
  let ingestRunBusy = false;
  const ingestReadHandles = new Set();

  function makeIngestAbortController() {
    if (typeof AbortController === 'function') return new AbortController();
    const signal = { aborted: false, addEventListener() {}, removeEventListener() {} };
    return { signal, abort() { signal.aborted = true; } };
  }

  function closeIngestReadHandle(h) {
    if (!h) return;
    if (h.reader) {
      const rd = h.reader;
      h.reader = null;
      rd.onload = rd.onerror = rd.onabort = null;
      try { if (rd.readyState === 1) rd.abort(); } catch (e) { /* 已结束的读取无需再取消 */ }
    }
    if (h.image) {
      const img = h.image;
      h.image = null;
      img.onload = img.onerror = null;
      try { img.src = ''; } catch (e) { /* 释放失败不影响批次取消 */ }
    }
    if (h.audio) {
      const au = h.audio;
      h.audio = null;
      au.onloadedmetadata = au.onerror = null;
      try { au.pause(); au.removeAttribute('src'); au.load(); } catch (e) { /* 浏览器可能已释放媒体 */ }
    }
    if (h.url) {
      try { URL.revokeObjectURL(h.url); } catch (e) { /* URL 可能已撤销 */ }
      h.url = '';
    }
    ingestReadHandles.delete(h);
  }

  function stopIngestWork() {
    if (typeof ingTimer !== 'undefined') {
      clearTimeout(ingTimer);
      ingTimer = 0;
    }
    if (ingestRunController) {
      try { ingestRunController.controller.abort(); } catch (e) { /* 已取消 */ }
      ingestRunController = null;
    }
    if (ingestBatchController) {
      try { ingestBatchController.controller.abort(); } catch (e) { /* 已取消 */ }
      ingestBatchController = null;
    }
    ingestRunSerial += 1;
    ingestRunBusy = false;
    Array.from(ingestReadHandles).forEach(closeIngestReadHandle);
  }

  function isIngestBatchCurrent(batchId, token) {
    const active = ingestBatchController;
    return !!active && active.batchId === batchId && active.token === token &&
      state.ingest.batchId === batchId && state.ingest.batchToken === token &&
      !(active.controller.signal && active.controller.signal.aborted) && state.overlay === 'ingest';
  }

  function isIngestRunCurrent(run) {
    return !!run && ingestRunController === run && run.runId === ingestRunSerial &&
      isIngestBatchCurrent(run.batchId, run.token) &&
      !(run.controller.signal && run.controller.signal.aborted);
  }

  function createIngestBatch() {
    stopIngestWork();
    const token = (Number(state.ingest.batchToken) || 0) + 1;
    const batchId = newIngestBatch();
    state.ingest.batchToken = token;
    state.ingest.batchId = batchId;
    state.ingest.cancelNote = '';
    const batch = { batchId, token, controller: makeIngestAbortController() };
    ingestBatchController = batch;
    return batch;
  }

  function cancelIngestBatch(note) {
    const wasRunning = ingestRunBusy || state.ingest.phase === 'rec';
    stopIngestWork();
    state.ingest.batchToken = (Number(state.ingest.batchToken) || 0) + 1;
    if (wasRunning) {
      (state.ingest.real || []).forEach((f) => {
        if (f && f.rec && f.rec.s === 'run') f.rec = { s: 'wait' };
      });
      state.ingest.phase = 'real';
      state.ingest.cancelNote = note || '整理已取消，可重新开始这一批。';
    }
  }

  function ensureIngestBatch() {
    const active = ingestBatchController;
    if (active && active.batchId === state.ingest.batchId && active.token === state.ingest.batchToken &&
      !(active.controller.signal && active.controller.signal.aborted)) return active;
    const batchId = state.ingest.batchId || newIngestBatch();
    const token = Number(state.ingest.batchToken) || 0;
    state.ingest.batchId = batchId;
    state.ingest.batchToken = token;
    const batch = { batchId, token, controller: makeIngestAbortController() };
    ingestBatchController = batch;
    return batch;
  }

  function createIngestRun(batch) {
    if (ingestRunBusy) return null;
    const run = {
      batchId: batch.batchId,
      token: batch.token,
      runId: ++ingestRunSerial,
      controller: makeIngestAbortController(),
      unlink: null,
    };
    const parentSignal = batch.controller.signal;
    if (parentSignal && typeof parentSignal.addEventListener === 'function') {
      const abortRun = () => run.controller.abort();
      if (parentSignal.aborted) abortRun();
      else {
        parentSignal.addEventListener('abort', abortRun, { once: true });
        run.unlink = () => parentSignal.removeEventListener('abort', abortRun);
      }
    }
    ingestRunController = run;
    ingestRunBusy = true;
    return run;
  }

  function snapshot() {
    // File/Blob 只用于本次识别；持久化时只留下可重新定位的文件元信息与缩略图。
    const real = (state.ingest.real || []).map((f) => ({
      name: String(f.name || '材料'),
      kind: String(f.kind || 'file'),
      size: Number(f.size) || 0,
      dur: Number(f.dur) || 0,
      thumb: typeof f.thumb === 'string' ? f.thumb : '',
      rec: f.rec && typeof f.rec === 'object' ? { ...f.rec } : null,
      sourceDocId: typeof f.sourceDocId === 'string' ? f.sourceDocId : '',
    }));
    return {
      v: 2,
      at: Date.now(),
      // 标记本快照的到期时间基于哪个演示时刻算的；旧快照没有这个字段时在读取时重算一遍。
      demoClock: demoNowMs(),
      checklist: state.checklist.map((c) => ({ id: c.id, state: c.state })),
      log: state.log,
      cards: state.cards.map((c) => ({ id: c.id, box: c.box, dueMs: c.dueMs, graded: c.graded })),
      todoDone: state.todoDone,
      todos: state.todos.map((td) => ({ ...td })),
      segments: state.segments.map((s) => ({ ...s })),
      trash: state.trash,
      prefs: state.prefs,
      network: state.network,
      pendingOps: state.pendingOps,
      course: state.course,
      scene: state.scene,
      questions: state.questions,
      tab: state.tab,
      knowledge: {
        filter: state.knowledge && state.knowledge.filter ? state.knowledge.filter : 'all',
        q: state.knowledge && typeof state.knowledge.q === 'string' ? state.knowledge.q : '',
        sort: state.knowledge && state.knowledge.sort ? state.knowledge.sort : 'ai',
        course: state.knowledge && typeof state.knowledge.course === 'string' ? state.knowledge.course : '',
      },
      lectures: state.lectures,
      notes: state.notes,
      anchors: state.anchors.filter((a) => a.thumb).map((a) => ({ id: a.id, tMs: a.tMs, page: a.page, src: a.src, thumb: a.thumb, label: a.label })),
      ingest: {
        batchId: state.ingest.batchId || null,
        batchToken: Number(state.ingest.batchToken) || 0,
        cancelNote: String(state.ingest.cancelNote || ''),
        phase: state.ingest.phase,
        src: state.ingest.src,
        step: state.ingest.step,
        at: state.ingest.at,
        saved: !!state.ingest.saved,
        demo: state.ingest.demo !== false,
        points: (state.ingest.points || []).map((p) => ({ ...p })),
        texts: (state.ingest.texts || []).map((t) => ({
          kind: t.kind,
          name: t.name,
          sourceId: t.sourceId,
          text: t.text,
          engine: t.engine,
          pages: Array.isArray(t.pages) ? t.pages.map((p) => ({ ...p })) : undefined,
        })),
        plan: (state.ingest.plan || []).map((p) => ({ ...p })),
        real,
      },
      seenGuide: !!state.seenGuide,
      backupAt: state.backupAt,
    };
  }

  function storageFailure(e, phase) {
    const name = String((e && e.name) || '');
    const code = Number(e && e.code);
    if (name === 'QuotaExceededError' || code === 22 || code === 1014) {
      return {
        kind: 'quota',
        title: '本机保存空间满了',
        detail: '先在「我的 → 设置」备份到文件，再清掉本机保存；清理浏览器站点数据也能腾出空间。',
        action: '备份后清掉本机保存',
      };
    }
    if (name === 'SecurityError' || /denied|private|disabled|not available/i.test(String((e && e.message) || ''))) {
      return {
        kind: 'unavailable',
        title: '浏览器不允许本机保存',
        detail: '请关闭无痕模式，或在地址栏允许此网页使用本机存储；当前会话仍可继续使用。',
        action: '换普通窗口再试',
      };
    }
    if (phase === 'parse') {
      return {
        kind: 'parse',
        title: '本机保存的数据读坏了',
        detail: '先尝试「备份到文件」；如果没有可用备份，可清掉本机保存后重新导入材料。',
        action: '备份后清掉本机保存',
      };
    }
    return {
      kind: 'unknown',
      title: '本机保存失败',
      detail: '请先备份到文件，再重试；也可以清掉本机保存后重新导入。',
      action: '备份后重试',
    };
  }

  let saveTimer = 0;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 180);
  }

  function saveState() {
    if (state.storeBlocked) return false;
    try {
      localStorage.setItem(STORE, JSON.stringify(snapshot()));
      state.savedAt = Date.now();
      state.storeBroken = false;
      state.storeError = null;
      return true;
    } catch (e) {
      const next = storageFailure(e, 'write');
        const was = state.storeError && state.storeError.kind;
      state.storeBroken = true;
      state.storeError = next;
      if (was !== next.kind && typeof toast === 'function') toast(next.title + ' · ' + next.action);
      return false;
    }
  }

  function loadState() {
    let d;
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return false;
      try {
        d = JSON.parse(raw);
      } catch (e) {
        state.storeBroken = true;
        state.storeBlocked = true;
        state.storeError = storageFailure(e, 'parse');
        return false;
      }
    } catch (e) {
      state.storeBroken = true;
      state.storeBlocked = true;
      state.storeError = storageFailure(e, 'read');
      return false;
    }
    if (!d || (d.v !== 1 && d.v !== 2)) {
      state.storeBroken = true;
      state.storeBlocked = true;
      state.storeError = storageFailure(new Error('unsupported store version'), 'parse');
      return false;
    }
    const byId = (arr) => new Map((Array.isArray(arr) ? arr : []).map((x) => [x.id, x]));
    const ck = byId(d.checklist);
    state.checklist.forEach((c) => {
      const r = ck.get(c.id);
      if (r && ['unknown', 'pass', 'fail', 'skip'].includes(r.state)) c.state = r.state;
    });
    if (Array.isArray(d.log)) state.log = d.log;
    const cd = byId(d.cards);
    const clockChanged = d.demoClock !== demoNowMs();
    state.cards.forEach((c) => {
      const r = cd.get(c.id);
      if (!r) return;
      if (typeof r.box === 'number' && r.box >= 1 && r.box <= 5) c.box = r.box;
      if (!clockChanged && typeof r.dueMs === 'number') {
        c.dueMs = r.dueMs;
      } else {
        // 旧版把到期时间按真实时钟存，现在演示现场统一到固定时钟，需要重算基准。
        const base = (DEMO.cards || []).find((x) => x.id === c.id);
        if (base) c.dueMs = demoNowMs() + base.dueInMs;
      }
      c.graded = r.graded || null;
    });
    if (d.todoDone && typeof d.todoDone === 'object') state.todoDone = d.todoDone;
    if (Array.isArray(d.trash)) state.trash = d.trash;
    if (d.prefs) state.prefs = Object.assign({}, state.prefs, d.prefs);
    if (d.network && state.networkTiers[d.network]) state.network = d.network;
    if (typeof d.pendingOps === 'number') state.pendingOps = d.pendingOps;
    if (d.course && typeof d.course === 'object') state.course = { ...state.course, ...d.course };
    if (d.scene && typeof d.scene === 'object') state.scene = { ...state.scene, ...d.scene };
    if (Array.isArray(d.questions)) state.questions = d.questions.slice();
    if (typeof d.tab === 'string' && VIEWS[d.tab]) state.tab = d.tab;
    if (d.knowledge && typeof d.knowledge === 'object') {
      state.knowledge = {
        filter: ['all', 'photo', 'voice', 'ppt', 'other'].includes(d.knowledge.filter) ? d.knowledge.filter : 'all',
        q: typeof d.knowledge.q === 'string' ? d.knowledge.q : '',
        sort: 'ai',
        course: typeof d.knowledge.course === 'string' ? d.knowledge.course : '',
      };
    }
    if (Array.isArray(d.todos) && d.todos.every((td) => td && td.id && typeof td.text === 'string')) {
      state.todos = d.todos.map((td) => ({ id: String(td.id), text: String(td.text), meta: String(td.meta || ''), done: !!td.done }));
    }
    if (Array.isArray(d.segments) && d.segments.every((s) => s && typeof s.text === 'string')) {
      state.segments = d.segments.map((s) => ({ ...s }));
    }
    if (Array.isArray(d.lectures) && d.lectures.length) {
      state.lectures = d.lectures;
      mergeLectureDigests(state.lectures);
      // 本讲日期始终跟演示现场的 startedAt 走，旧快照里存着的日期不沿用
      state.lectures.forEach((l) => {
        if (l.state === 'live') l.date = weekdayCN(state.scene.startedAt) + ' ' + fmtHHMM(state.scene.startedAt);
      });
    }
    if (Array.isArray(d.notes)) state.notes = d.notes;
    if (Array.isArray(d.anchors)) {
      const have = new Set(state.anchors.map((a) => a.id));
      d.anchors.forEach((a) => {
        if (a && a.id && !have.has(a.id) && typeof a.thumb === 'string') state.anchors.push(a);
      });
    }
    if (d.ingest && typeof d.ingest === 'object') {
      const ing = d.ingest;
      state.ingest.phase = ['idle', 'scan', 'real', 'rec', 'done'].includes(ing.phase) ? ing.phase : 'idle';
      state.ingest.src = typeof ing.src === 'string' ? ing.src : 'all';
      state.ingest.step = Number.isFinite(ing.step) ? ing.step : 0;
      state.ingest.at = ing.at || null;
      state.ingest.saved = !!ing.saved;
      state.ingest.batchToken = Number.isFinite(Number(ing.batchToken)) ? Number(ing.batchToken) : 0;
      state.ingest.cancelNote = typeof ing.cancelNote === 'string' ? ing.cancelNote : '';
      state.ingest.demo = ing.demo !== false;
      state.ingest.points = Array.isArray(ing.points) ? ing.points.map((p) => ({ ...p })) : [];
      state.ingest.texts = Array.isArray(ing.texts) ? ing.texts.map((t) => ({
        kind: t.kind,
        name: t.name,
        sourceId: t.sourceId,
        text: t.text,
        engine: t.engine,
        pages: Array.isArray(t.pages) ? t.pages.map((p) => ({ ...p })) : undefined,
      })) : [];
      state.ingest.plan = Array.isArray(ing.plan) ? ing.plan.map((p) => ({ ...p })) : [];
      state.ingest.real = Array.isArray(ing.real) ? ing.real.map((f, i) => ({
        name: String(f.name || '材料'), kind: String(f.kind || 'file'), size: Number(f.size) || 0,
        dur: Number(f.dur) || 0, thumb: typeof f.thumb === 'string' ? f.thumb : '', rec: f.rec && typeof f.rec === 'object' ? { ...f.rec } : null,
         sourceDocId: typeof f.sourceDocId === 'string' && f.sourceDocId ? f.sourceDocId : 'restored:doc:' + i, blob: null,
      })) : [];
      state.ingest.batchId = typeof ing.batchId === 'string' ? ing.batchId : null;
      // 刷新后 Blob 不可恢复：识别中的批次不能继续停在 rec/「正在识别」，否则没有重新选择入口。
      // 已完成的 OCR/ASR 结果仍作为历史摘要保留；只有 run 状态回到待处理，避免把旧文件当成当前输入。
      if (!state.ingest.demo && state.ingest.phase === 'rec') {
        state.ingest.phase = 'real';
        state.ingest.real.forEach((f) => {
          if (f && f.rec && f.rec.s === 'run') f.rec = { s: 'wait' };
        });
        state.ingest.cancelNote = '刷新中断了识别；原文件不会保留，请重新选择文件后再开始。';
      }
      // v1 only had saved; v2 has the actual projection. Old snapshots remain usable.
      if (state.ingest.saved && state.ingest.points.length && !state.segments.some((s) => s.origin === 'ingest')) projectIngest();
    }
    // 看过引导要记住：刷新 / 关页 / 第二天再开都不该把人打回教学首屏。
    // 只有从没存过快照（loadState 早退）时才是第一次来，initState 里 seenGuide 本来就是 false。
    if (typeof d.seenGuide === 'boolean') state.seenGuide = d.seenGuide;
    else state.seenGuide = false;
    if (d.backupAt) state.backupAt = d.backupAt;
    state.storeBroken = false;
    state.storeError = null;
    state.storeBlocked = false;
    state.savedAt = Number(d.at) || Date.now();
    return true;
  }

  // ---------------------------------------------------------------- 基础件

  const hhmm = (ms) => {
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };

  function chip(text, kind) {
    return `<span class="chip ${kind || 'plain'}"><b class="dot"></b>${esc(text)}</span>`;
  }

  function pill(text, iconId) {
    return `<span class="pill">${iconId ? icon(iconId) : ''}${text}</span>`;
  }

  function wave(n, cls, seed) {
    let out = '';
    for (let i = 0; i < n; i++) {
      const v = 18 + Math.abs(Math.sin((i + (seed || 0)) * 0.7)) * 62 + (i % 5) * 4;
      out += `<b style="height:${v.toFixed(0)}%"></b>`;
    }
    return `<span class="wave ${cls || ''}" aria-hidden="true">${out}</span>`;
  }

  function meter(ratio, cls) {
    const w = Math.max(0, Math.min(1, ratio)) * 100;
    return `<span class="meter ${cls || ''}"><i style="width:${w.toFixed(1)}%"></i></span>`;
  }

  function sections(head, body, foot) {
    return `<div class="screen-head">${head}</div>${body}${foot ? `<div class="screen-foot">${foot}</div>` : ''}`;
  }

  // ---------------------------------------------------------------- 今天

  /** 今天页的「今天的课」：读本机课表，按学期周次过滤出当天的那几节。
      学期没设就只按星期过滤；学期设了但今天不在学期日期内，就明说「不在学期内」，不硬凑。 */
  function todayCourses() {
    const P = window.ShikeTimetableParse;
    const out = { list: [], week: null, outside: false, hasStore: false };
    if (!P || typeof P.normalize !== 'function') return out;
    let data = null;
    try { data = readTimetableForBackup(); } catch (e) { return out; }
    const raw = Array.isArray(data) ? data : data && Array.isArray(data.courses) ? data.courses : [];
    out.hasStore = raw.length > 0;
    let semester = null;
    try {
      const sem = P.normalizeSemester(data && !Array.isArray(data) ? data.semester : null);
      semester = sem && sem.ok ? sem.semester : null;
    } catch (e) { semester = null; }
    const now = new Date(state.nowMs);
    if (Number.isNaN(now.getTime())) return out;
    const dow = now.getDay() || 7;
    if (semester) {
      out.week = P.currentWeek(semester, now);
      if (out.week == null) { out.outside = true; return out; }
    }
    const rows = [];
    raw.forEach((r) => {
      let n = null;
      try { n = P.normalize(r, (r && r.origin) || 'saved'); } catch (e) { n = null; }
      if (!n || !n.ok || n.weekday !== dow) return;
      if (out.week != null && Array.isArray(n.weeks) && n.weeks.length && n.weeks.indexOf(out.week) < 0) return;
      rows.push(n);
    });
    rows.sort((a, b) => P.minutes(a.startTime) - P.minutes(b.startTime) || a.course.localeCompare(b.course, 'zh'));
    out.list = rows;
    return out;
  }

  /** 「今天的课」那一块：点哪一行都只是进课表，不替你跳去别的地方。 */
  function todayCoursesHtml() {
    const P = window.ShikeTimetableParse;
    if (!P) return '';
    const t = todayCourses();
    const head = `<div class="tt-today-head">
        <p class="eyebrow">今天的课${t.week != null ? ' · 第 ' + t.week + ' 周' : ''}</p>
        <button type="button" class="tt-today-all" data-tab="timeline">全部课表</button>
      </div>`;
    const now = new Date(state.nowMs);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let nextMarked = false;
    const rows = t.list
      .map((c) => {
        const s = P.minutes(c.startTime);
        const e = P.minutes(c.endTime);
        let tag = '';
        if (nowMin >= s && nowMin < e) tag = '<span class="tt-tag">正在上</span>';
        else if (!nextMarked && nowMin < s) {
          tag = '<span class="tt-tag tt-tag-soft">下一节</span>';
          nextMarked = true;
        }
        const weeks = Array.isArray(c.weeks) && c.weeks.length ? `<span class="tt-tag tt-tag-soft">${esc(P.formatWeeks(c.weeks))}</span>` : '';
        const meta = [c.startTime + '-' + c.endTime, c.location, c.teacher].filter(Boolean).join(' · ');
        return `<button type="button" class="tt-today-row" data-tab="timeline">
          <span class="tt-day">${esc(P.DAY_NAMES[c.weekday - 1] || '')}</span>
          <span class="tt-main"><b>${esc(c.course)}</b><span>${esc(meta)}</span></span>
          <span class="tt-today-tags">${tag}${weeks}</span>
        </button>`;
      })
      .join('');
    const empty = !t.hasStore
      ? '<p class="tt-today-empty">还没有课表。导入一次，这一页就会告诉你今天上什么。</p>'
      : t.outside
        ? '<p class="tt-today-empty">今天不在学期日期内，课表里这周没有课。</p>'
        : '<p class="tt-today-empty">今天没有课。</p>';
    return `<section class="tt-today" aria-label="今天的课">${head}${rows || empty}</section>`;
  }

  function viewToday() {
    const doneCount = state.todos.filter((td) => state.todoDone[td.id]).length;
    const dueCount = due().length;
    const todoHtml = state.todos
      .map((td) => {
        const done = !!state.todoDone[td.id];
        return `
        <button class="listrow" data-act="todo" data-id="${td.id}" aria-pressed="${done}">
          <span class="tile-icon ${done ? 'ok' : 'checkbox'}" style="width:26px;height:26px;border-radius:50%">${done ? icon('check-sm') : ''}</span>
          <span class="grow body" style="${done ? 'color:var(--ink-3);text-decoration:line-through' : ''}">${esc(td.text)}</span>
        </button>`;
      })
      .join('');

    // 全部做完：给一个明确的收尾 + 唯一去处，不留一堆入口
    const doneBlock = `
      <div class="today-done card dashed mt-8">
        <p class="body">今天的 ${state.todos.length} 件都做完了。</p>
        <p class="micro mt-4">${dueCount ? '还有 ' + dueCount + ' 张卡到期，过一遍正好。' : '没有到期的卡；可以合上手机，明天再来。'}</p>
        ${dueCount ? `<button class="btn primary mt-12" data-act="go" data-go="review">去复习 ${dueCount} 张卡</button>` : ''}
      </div>`;

    // 用法说明是常驻的：只有「真正收下了导入结果」且「已经看过引导」才收起教学区。
    // 之前用 !state.ingest.saved 判断，演示材料一跑完 saved 就变 true，
    // 用户还没搞懂产品，教学页就消失了——这里改成看有没有真正落地的知识点，并且用户已经看过引导。
    const taught = state.ingest.saved && state.ingest.points.length > 0 && state.seenGuide;
    if (!taught) {
      return `
        <div class="today-hero">
          <h1 class="today-hero-title">拾课</h1>
          <p class="today-hero-sub">AI 帮你整理课堂材料，智能复习知识点</p>
        </div>

        ${todayCoursesHtml()}

        <!-- 简化版快速指引 -->
        <div class="today-simple-guide">
          <div class="today-simple-step">
            <span class="today-simple-num">1</span>
            <span class="today-simple-text">导入课堂材料</span>
          </div>
          <div class="today-simple-step">
            <span class="today-simple-num">2</span>
            <span class="today-simple-text">AI 自动整理重点</span>
          </div>
          <div class="today-simple-step">
            <span class="today-simple-num">3</span>
            <span class="today-simple-text">按时复习巩固</span>
          </div>
        </div>

        <!-- 核心操作区域 -->
        <div class="today-core-actions">
          <div class="today-action-group">
            <button class="today-main-btn" type="button" data-act="ingPickQuick" data-kind="photo">
              <span class="today-main-icon">${icon('camera')}</span>
              <span class="today-main-label">拍照导入</span>
              <span class="today-main-desc">板书、笔记照片</span>
            </button>
            
            <button class="today-main-btn" type="button" data-act="ingPickQuick" data-kind="audio">
              <span class="today-main-icon">${icon('mic')}</span>
              <span class="today-main-label">录音导入</span>
              <span class="today-main-desc">课堂录音文件</span>
            </button>
            
            <button class="today-main-btn" type="button" data-act="ingPickQuick" data-kind="ppt">
              <span class="today-main-icon">${icon('book')}</span>
              <span class="today-main-label">课件导入</span>
              <span class="today-main-desc">PPT、Word 文档</span>
            </button>
          </div>
          
          <div class="today-demo-action">
            <button class="today-demo-btn" type="button" data-act="ovl" data-o="ingest">
              查看演示效果
              ${icon('chev')}
            </button>
          </div>
        </div>

        <p class="today-privacy-note">数据仅保存在本机，安全私密</p>`;
    }

    return `
      <div class="row between">
        <p class="eyebrow">${weekdayCN(state.scene.startedAt)} ${fmtHHMM(state.scene.startedAt)} · ${esc(state.course.title)}</p>
        <span class="row gap-6">
          <button class="iconbtn" data-act="ovl" data-o="how">${icon('question')}<span class="iconbtn-label">怎么看这些</span></button>
        </span>
      </div>

      ${todayCoursesHtml()}

      <div class="today-import" role="group" aria-labelledby="todayImportTitle">
        <p class="eyebrow" id="todayImportTitle">再导入一节课的材料</p>
        <div class="today-import-grid mt-10">
          <button class="today-import-action" type="button" data-act="ingPickQuick" data-kind="photo" aria-label="导入图片，选择照片或拍摄照片">
            <span class="today-import-icon">${icon('camera')}</span>
            <span class="today-import-label">图片</span>
            <span class="today-import-note">拍照 / 相册</span>
          </button>
          <button class="today-import-action" type="button" data-act="ingPickQuick" data-kind="audio" aria-label="导入语音，选择录音文件">
            <span class="today-import-icon">${icon('mic')}</span>
            <span class="today-import-label">语音</span>
            <span class="today-import-note">选择录音</span>
          </button>
          <button class="today-import-action" type="button" data-act="ingPickQuick" data-kind="ppt" aria-label="导入 PPT 课件文件">
            <span class="today-import-icon">${icon('book')}</span>
            <span class="today-import-label">PPT</span>
            <span class="today-import-note">选择课件</span>
          </button>
        </div>
        <button class="today-demo-link mt-10" type="button" data-act="ovl" data-o="ingest">没有材料？先用演示材料体验 ${icon('chev')}</button>
      </div>

      ${ingestStrip()}

      <div class="section-head mt-20">
        <p class="eyebrow">今天要做的${state.todos.length ? ' · 还剩 ' + (state.todos.length - doneCount) + ' 件' : ''}</p>
      </div>
      ${
        state.todos.length === 0 || doneCount === state.todos.length
          ? doneBlock
          : `<div class="card mt-8 tight-pad">${todoHtml}</div>`
      }

      <p class="footnote mt-16">这一讲在你手机上。同步是可选的，不打开就不传。</p>`;
  }

  /** 导入之后今天页顶部的那一条：简洁的成功提示 */
  function ingestStrip() {
    const n = state.ingest.points.length;
    const pn = (state.ingest.plan || []).length;
    
    if (!state.ingest.demo) {
      return `<div class="success-banner mt-12">
        <div class="success-content">
          <span class="success-icon">${icon('check')}</span>
          <div class="success-text">
            <p class="success-title">导入完成</p>
            <p class="success-desc">已整理 ${n} 个知识点，${pn} 条复习计划</p>
          </div>
        </div>
        <div class="success-actions">
          <button class="success-btn primary" data-act="go" data-go="check">查看知识点</button>
          <button class="success-btn" data-act="go" data-go="review">开始复习</button>
        </div>
      </div>`;
    }
    
    return `<div class="success-banner mt-12">
      <div class="success-content">
        <span class="success-icon">${icon('spark')}</span>
        <div class="success-text">
          <p class="success-title">演示完成</p>
          <p class="success-desc">AI 整理了 ${n} 个知识点，${pn} 条复习计划</p>
        </div>
      </div>
      <div class="success-actions">
        <button class="success-btn primary" data-act="go" data-go="check">查看效果</button>
        <button class="success-btn" data-act="ovl" data-o="ingest">导入材料</button>
      </div>
    </div>`;
  }

  /** 时间轴：从「课表」屏里点进来的一屏，原来的内容一点没动 */
  function ovlTimeline() {
    const sc = state.scene;
    const segs = state.segments;
    const head = ovlHeadHtml('时间轴', esc(state.course.title));
    if (!segs.length) {
      return {
        head,
        body: `<div class="card dashed mt-8">
          <p class="body">这一讲还没有转写。</p>
          <p class="micro mt-4">录音开始后，每段都会出现在这里；拍的照片会钉在当时的页上。</p>
          <button class="btn primary mt-12" data-act="insert">记一条，开始听</button>
        </div>`,
      };
    }
    const weak = segs.filter((s) => SK.band(s.conf) !== 'high').length;

    const intro = `
      <p class="body mt-2" style="color:var(--ink-2)">${segs.length} 段 · ${SK.mmss(sc.durationMs)} · 拍到 ${sc.covered} 页${weak ? ' · ' + weak + ' 段没听清' : ''}</p>`;

    const cap = state.railShown || 8;
    const shown = segs.length > cap ? segs.slice(0, cap) : segs;
    const rows = shown
      .map((s, i) => {
        const weakSeg = SK.band(s.conf) !== 'high';
        const start = s.startMs;
        const pageAt = state.anchors.filter((a) => a.tMs <= start).pop();
        const page = pageAt ? pageAt.page : 0;
        const thumb = pageAt && pageAt.thumb;
        // 这条轴上也放你自己记的东西：录音/笔记落在哪一段就出现在哪一段
        const nextStart = segs[i + 1] ? segs[i + 1].startMs : Infinity;
        const notesHere = state.notes.filter((n) => n.tMs >= start && n.tMs < nextStart);
        const meta =
          (s.sourceFile ? '来源 ' + esc(s.sourceFile) + ' · ' : '') +
          (s.pageTurn && page
            ? '板书 · 第 ' + page + ' 页'
            : page && pageAt
              ? '照片 · ' + SK.mmss(pageAt.tMs)
              : '这一段的照片没对上页') +
          (SK.band(s.conf) === 'low' ? ' · 低可信，这段没听清' : SK.band(s.conf) === 'mid' ? ' · 中可信' : ' · 高可信');
        return `
        <div class="rail mt-16">
          <div class="stack gap-4">
            <span class="rail-time">${SK.mmss(start)}</span>
            <span class="rail-glyph">${wave(7, weakSeg ? 'faint' : 'blue', i * 3)}</span>
          </div>
          <div class="rail-body">
            <div class="card ${weakSeg ? 'dashed' : ''}" style="padding:14px">
              <p class="title">${esc(s.text)}</p>
              <p class="meta mt-8">${meta}</p>
              ${thumb ? `<img class="rail-thumb mt-8" src="${esc(thumb)}" alt="这一段拍的板书">` : ''}
              ${notesHere
                .map(
                  (n) =>
                    `<p class="note mt-8">${esc(n.text)}${n.sec ? ' · 录了 ' + Math.round(n.sec) + ' 秒（原声不保存）' : ''}</p>`,
                )
                .join('')}
            </div>
          </div>
        </div>`;
      })
      .join('');

    const more =
      segs.length > shown.length
        ? `<button class="btn ghost mt-16" data-act="railMore">再展开 ${Math.min(8, segs.length - shown.length)} 段（还剩 ${segs.length - shown.length} 段）</button>`
        : '';
    return {
      head,
      body: intro + rows + more + `<p class="footnote mt-20">照片拍到 ${sc.covered} / ${sc.pageCount} 页。缺的那几页没有板书可看，问这一讲时只用文字。</p>`,
    };
  }

  /** 课表：底栏第二屏。最显眼的位置就是「导入课程表」。 */
  function viewSchedule() {
    return `
      <div class="row between">
        <p class="eyebrow">课表</p>
        <button class="iconbtn" data-act="ovl" data-o="timeline">${icon('timeline')}<span class="iconbtn-label">时间轴</span></button>
      </div>
      <div id="timetableMount" aria-label="我的课表"></div>`;
  }

  // ---------------------------------------------------------------- 知识点（保留 check key，旧链接仍能打开）

  const KNOWLEDGE_SOURCE = {
    all: { label: '全部', cls: 'plain' },
    photo: { label: '图片', cls: 'blue' },
    voice: { label: '语音', cls: 'mint' },
    ppt: { label: 'PPT', cls: 'amber' },
    other: { label: '其他', cls: 'plain' },
  };
  const KNOWLEDGE_ICON = { photo: 'camera', voice: 'mic', ppt: 'book', other: 'spark' };
  const KNOWLEDGE_TILE = { photo: 'blue', voice: 'ok', ppt: 'amber', other: '' };

  function normalizeSource(value) {
    const v = String(value || '').toLowerCase();
    if (/语音|录音|voice|audio|听写/.test(v)) return 'voice';
    if (/图片|照片|photo|image|ocr/.test(v)) return 'photo';
    if (/ppt|课件|presentation|slide/.test(v)) return 'ppt';
    return 'other';
  }

  /** 知识点这一屏的原始条目：导入的分段优先，没有分段就用导入结果本身。 */
  function knowledgeRows() {
    const rows = [];
    const seen = new Set();
    const add = (p, fromSegment) => {
      const text = String((p && (p.text || p.title)) || '').trim();
      if (!text) return;
      const ev = (p && p.evidence) || {};
      const source = normalizeSource(p.src || p.source || p.kind || ev.source || '');
      const page = p.page != null ? Number(p.page) : ev.page != null ? Number(ev.page) : null;
      const sec = p.sec != null ? Number(p.sec) : ev.sec != null ? Number(ev.sec) : null;
      const at = String(p.at || p.locator || ev.locator || (page != null ? '第 ' + page + ' 页' : sec != null ? '语音 · ' + Math.round(sec) + ' 秒' : p.startMs != null ? SK.mmss(Number(p.startMs)) : '')).trim();
      const sourceFile = String(p.sourceFile || p.fileName || ev.sourceFile || ev.fileName || (fromSegment ? '课堂导入' : '导入材料'));
      const sourceId = String(p.sourceId || ev.sourceId || '');
       const id = String(p.id || 'kp-' + rows.length);
      if (seen.has(id)) return;
      seen.add(id);
      const conf = Number(p.conf);
      rows.push({
        id,
        text,
        source,
        sourceId,
        at,
        page: Number.isFinite(page) ? page : null,
        sec: Number.isFinite(sec) ? sec : null,
        sourceFile,
        conf: Number.isFinite(conf) && conf > 0 ? conf : null,
        quote: String(ev.quote || '').trim(),
        // at 里已经写了时间码或页码时，不再重复补「N 秒 / 第 N 页」
        detailAt: [at, page != null && !/页|p\.?\s*\d+/i.test(at) ? '第 ' + page + ' 页' : '', sec != null && sec > 0 && !/\d+:\d{2}/.test(at) ? Math.round(sec) + ' 秒' : ''].filter(Boolean).join(' · '),
        demo: sourceFile === '演示材料' || ev.kind === 'demo' || (ev.kind === 'ingest' && sourceFile === '演示材料'),
        index: rows.length,
      });
    };
    const ingestSegments = (Array.isArray(state.segments) ? state.segments : []).filter((s) => s && s.origin === 'ingest');
    if (ingestSegments.length) {
      ingestSegments.forEach((s) => add(s, true));
    } else {
      (Array.isArray(state.ingest && state.ingest.points) ? state.ingest.points : []).forEach((p) => add(p, false));
    }
    return rows;
  }

  function viewCheck() {
    const ks = state.knowledge || (state.knowledge = { filter: 'all', q: '', sort: 'ai' });
    const sourceMeta = KNOWLEDGE_SOURCE;
    const rows = knowledgeRows();

    const q = String(ks.q || '').trim().toLowerCase();
    const course = String(ks.course || '').trim();
    const courseKey = course.toLowerCase();
    const inCourse = (r) => !courseKey || [r.text, r.sourceFile, r.at, r.detailAt].join(' ').toLowerCase().includes(courseKey);
    const counts = { all: rows.length, photo: 0, voice: 0, ppt: 0, other: 0 };
    rows.forEach((r) => { counts[r.source] += 1; });
    const courseRows = courseKey ? rows.filter(inCourse) : rows;
    const items = courseRows
      .filter((r) => ks.filter === 'all' || r.source === ks.filter)
      .filter((r) => !q || [r.text, r.sourceFile, r.at, sourceMeta[r.source].label].join(' ').toLowerCase().includes(q))
      .slice()
      .sort((a, b) => {
        const sourceOrder = { voice: 0, photo: 1, ppt: 2, other: 3 };
        const locationOrder = (r) => {
          if (r.page != null) return r.page;
          if (r.sec != null) return r.sec;
          const m = r.at.match(/第\s*(\d+)\s*(?:页|句|行)|p\.?\s*(\d+)/i);
          return m ? Number(m[1] || m[2]) : r.index;
        };
        return sourceOrder[a.source] - sourceOrder[b.source] ||
          a.sourceFile.localeCompare(b.sourceFile, 'zh-CN') ||
          locationOrder(a) - locationOrder(b) || a.index - b.index;
      });
    const filters = `<div class="seg mt-16">${['all', 'photo', 'voice', 'ppt']
      .map((k) => `<button data-act="knowledgeFilter" data-k="${k}" class="${ks.filter === k ? 'on' : ''}">${sourceMeta[k].label}<span class="n">${counts[k]}</span></button>`)
      .join('')}</div>`;
    const courseBar = courseKey
      ? `<div class="card blue mt-12 tight-pad knowledge-course-bar"><div class="row between gap-8"><p class="body knowledge-course-title" style="min-width:0"><b>${icon('cal')} ${esc(course)}</b> 的知识 · ${courseRows.length} 条</p><button class="btn ghost-sm" data-act="knowledgeCourseClear">看全部</button></div><p class="micro mt-6">${courseRows.length ? '点任意一条，AI 会用这份材料说明它是什么。' : '这门课还没有导入材料：点右上角「导入材料」，选图片、录音或 PPT。'}</p></div>`
      : '';
    // 空状态：和「今天」的首启用法呼应，把「怎么操作」直接画在空屏上，而不是让用户自己猜。
    const emptyState = rows.length
      ? `<div class="card dashed knowledge-empty mt-16"><span class="knowledge-empty-icon">${icon('search')}</span><p class="body mt-10">没有符合条件的知识点。</p><p class="micro mt-4">换一个来源筛选或清空搜索。</p><button class="btn ghost-sm mt-10" data-act="knowledgeReset">看全部</button></div>`
      : `<div class="knowledge-empty knowledge-empty-hero mt-16">
          <p class="knowledge-empty-title">这里还空着。</p>
          <p class="knowledge-empty-sub">导入一份课堂材料，知识点会自动出现在这里。</p>
          <div class="knowledge-empty-steps">
            <div class="knowledge-empty-step"><span class="knowledge-empty-num">1</span><span>在「今天」导入图片 / 语音 / PPT</span></div>
            <div class="knowledge-empty-step"><span class="knowledge-empty-num">2</span><span>AI 按出处整理成知识点，落到这一屏</span></div>
            <div class="knowledge-empty-step"><span class="knowledge-empty-num">3</span><span>点任意一条，问 AI 它是什么</span></div>
          </div>
          <button class="btn primary mt-14" data-act="ovl" data-o="ingest">现在就导入一份材料</button>
          <button class="today-demo-link mt-8" type="button" data-act="ovl" data-o="ingest">没有材料？先用演示材料看效果 ${icon('chev')}</button>
        </div>`;
    const cards = items.length
      ? `<div class="card mt-12 tight-pad knowledge-list">${items
          .map((r) => `<button class="listrow knowledge-row" style="width:100%;text-align:left" data-act="knowledgeOpen" data-i="${r.index}" aria-label="打开${esc(r.text)}的知识说明">
              <span class="tile-icon knowledge-source-icon ${KNOWLEDGE_TILE[r.source] || ''}">${icon(KNOWLEDGE_ICON[r.source] || 'spark')}</span>
              <span class="grow stack gap-4 knowledge-row-copy" style="align-items:flex-start;min-width:0">
                <span class="body" style="text-align:left">${esc(r.text)}</span>
                <span class="micro">${esc(r.detailAt || r.at || '当天导入')} · ${esc(r.sourceFile)}${r.demo ? ' · 演示' : ''}</span>
                <span class="micro knowledge-row-action">${icon('explain')}<span>点一下，问 AI 这条是什么</span></span>
              </span>
              <span class="chip ${sourceMeta[r.source].cls}">${sourceMeta[r.source].label}</span>
            </button>`)
          .join('')}</div>`
      : emptyState;
    // 头部：标题即数据；操作提示放在搜索框 placeholder 和列表行内，头部不再堆说明文字。
    return `<div class="row between knowledge-head"><div><p class="eyebrow">知识点 · 今天的 ${rows.length} 条</p><p class="micro mt-2">点一条，AI 用当时的材料说明它</p></div><button class="btn ghost-sm" data-act="ovl" data-o="ingest">${icon('plus')}导入材料</button></div>
      <div class="searchbox mt-12"><span>${icon('search')}</span><input id="knowledgeSearch" type="search" value="${esc(ks.q)}" placeholder="搜知识点、出处或文件名" autocomplete="off"><button class="iconbtn" data-act="knowledgeReset" aria-label="清空搜索">×</button></div>
      ${courseBar}
      ${filters}
      ${cards}`;
  }

  // ---------------------------------------------------------------- 复习

  function viewReview() {
    const list = due();
    const next = list[0];

    const head = `
      <p class="eyebrow">复习</p>
      <h1 class="display">${esc(state.course.title)}</h1>
      <p class="body mt-6" style="color:var(--ink-2)">今天 ${list.length} 张到期 · 一共 ${state.cards.length} 张卡</p>`;

    let cardHtml = `<div class="card dashed mt-16">
      <p class="body">今天的卡都还完啦。</p>
      <p class="micro mt-4">下一张 ${SK.until(Math.min.apply(null, state.cards.map((c) => c.dueMs)), state.nowMs)}。</p>
      <div class="row gap-8 mt-10">
        <button class="btn ghost-sm" data-act="go" data-go="timeline">回看时间轴</button>
        <button class="btn ghost-sm" data-act="go" data-go="today">回今天</button>
      </div>
    </div>`;

    if (next) {
      const flipped = !!state.flipped[next.id];
      cardHtml = `
        <div class="card mt-16 memcard ${flipped ? 'flipped' : ''}" data-act="flip" data-id="${next.id}">
          <p class="question mt-4" style="font-size:21px">${esc(next.q)}</p>
          <div class="face-front">
            <p class="micro mt-16">点一下看答案</p>
          </div>
          <div class="face-back">
            <p class="answer">${esc(next.a)}</p>
            <div class="row gap-8 mt-14">
              <button class="btn tile" style="flex:1;color:var(--rose)" data-act="grade" data-id="${next.id}" data-ok="0">忘了</button>
              <button class="btn tile" style="flex:1" data-act="grade" data-id="${next.id}" data-ok="2">有点难</button>
              <button class="btn tile" style="flex:1;color:var(--mint)" data-act="grade" data-id="${next.id}" data-ok="1">记得</button>
            </div>
          </div>
        </div>`;
    }

    const later = state.cards
      .filter((c) => c.dueMs > state.nowMs)
      .sort((a, b) => a.dueMs - b.dueMs)
      .slice(0, 2)
      .map(
        (c) => `<div class="listrow">
          <span class="grow meta" style="color:var(--ink)">${esc(c.q)}</span>
          <span class="micro" style="white-space:nowrap">${SK.until(c.dueMs, state.nowMs)}</span>
        </div>`,
      )
      .join('');

    return (
      head +
      cardHtml +
      (later ? `<p class="eyebrow mt-20">接下来</p><div class="card mt-8 tight-pad">${later}</div>` : '') +
      (state.cards.filter((c) => c.dueMs > state.nowMs).length > 2 ? `<p class="micro mt-8">另外 ${state.cards.filter((c) => c.dueMs > state.nowMs).length - 2} 张在之后几天</p>` : '') +
      `<div class="row between mt-20">
         <p class="meta">今天课上还有 ${state.questions.length} 个问题没弄懂</p>
         <button class="btn ghost-sm" data-act="ovl" data-o="ask">问这一讲</button>
       </div>`
    );
  }


  // ---------------------------------------------------------------- 接力链接
  // 链接本身就是接力包：#handoff=<base64url(JSON)>，不带音频、不带照片原图。
  // 换来换去的东西只有三样：停在哪、哪几条待确认、哪几条改动没送到。

  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlDecode(str) {
    const b = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b + '='.repeat((4 - (b.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function handoffLink() {
    const pack = SK.packHandoff(state, state.nowMs);
    const base = location.href.split('#')[0];
    return base + '#handoff=' + b64urlEncode(pack.json);
  }

  function decodeHandoff(text) {
    const raw = String(text || '').trim();
    if (!raw) {
      return { ok: false, code: 'empty', why: '还什么都没贴。', hint: '在另一台设备上打开「接力」，点「复制链接」，整段贴过来。' };
    }
    const m = raw.match(/#handoff=([A-Za-z0-9\-_]+)/);
    const body = m ? m[1] : raw;
    let json = '';
    try {
      json = body.trim().startsWith('{') ? body : b64urlDecode(body);
    } catch (e) {
      return { ok: false, code: 'base64', why: '这段解不开：不是接力链接，或者复制时少了一截。', hint: '重新点一次「复制链接」，从 http 开头一直到最后一个字符都要。' };
    }
    let p = null;
    try {
      p = JSON.parse(json);
    } catch (e) {
      return { ok: false, code: 'json', why: '解出来的不是 JSON。', hint: '可能贴的是别的东西；回到那台设备重新复制。' };
    }
    if (!p || p.v !== 1 || !p.stop || typeof p.stop.tMs !== 'number') {
      return { ok: false, code: 'shape', why: '不是这一版的接力包（缺 v 或 stop）。', hint: '两台设备用同一个版本的拾课再接力。' };
    }
    return {
      ok: true,
      code: 'ok',
      payload: p,
      sameCourse: String(p.course || '') === state.course.title,
      preview: {
        course: String(p.course || '（没写讲次）'),
        at: SK.mmss(p.stop.tMs),
        page: p.stop.page || 0,
        open: Array.isArray(p.open) ? p.open.length : 0,
        due: p.dueQuestions || 0,
        pending: p.pendingOps || 0,
        next: String(p.next || ''),
        clock: p.clock ? p.clock.tier || '' : '',
      },
    };
  }

  /** 接上：先预检再看结果；不同讲就拒绝，别把位置挪到别人的课上。 */
  function applyHandoff(text) {
    const r = decodeHandoff(text);
    if (!r.ok) return r;
    if (!r.sameCourse) {
      return { ok: false, code: 'course', why: '这是「' + r.preview.course + '」的接力，不是这一讲。', hint: '先在课程库切到那一讲，再接。' };
    }
    const p = r.payload;
    state.scene.endMs = p.stop.tMs;
    state.scene.currentPage = p.stop.page || 0;
    state.scene.segIndex = p.stop.seg || 0;
    if (typeof p.pendingOps === 'number') state.pendingOps = Math.max(state.pendingOps, p.pendingOps);
    state.handoffDone = true;
    state.handoffAt = Date.now();
    render();
    return { ok: true, payload: p };
  }

  function handoffPreviewHtml() {
    const r = state.handoffPreview;
    if (!r) return '';
    if (!r.ok) {
      return `<div class="card mt-12 tight-pad" style="border-color:var(--rose)">
        <p class="body">${esc(r.why)}</p>
        <p class="micro mt-4">${esc(r.hint)}</p>
        <p class="micro mt-6" style="color:var(--ink-3)">码：${esc(r.code)}</p>
      </div>`;
    }
    const p = r.preview;
    const line = r.sameCourse ? '和这一讲是同一讲' : '不是这一讲';
    return `<div class="card mt-12 tight-pad">
      <p class="eyebrow">接上会变成</p>
      <p class="body mt-4">停在 ${esc(p.at)} · p.${p.page}</p>
      <p class="micro mt-4">${line} · 待确认 ${p.open} 件 · 没送到 ${p.pending} 条 · 到期卡 ${p.due} 张</p>
      ${p.next ? `<p class="micro mt-4">那边写下的下一步：${esc(p.next)}</p>` : ''}
      ${p.clock ? `<p class="micro mt-4">那边的计时准不准：${esc(p.clock)}</p>` : ''}
      ${r.sameCourse
        ? `<div class="row gap-8 mt-12">
            <button class="btn primary" style="flex:1.4" data-act="handoffApply">接上，停在这里</button>
            <button class="btn ghost" style="flex:1" data-act="handoffReset">取消</button>
          </div>`
        : `<p class="micro mt-8" style="color:var(--rose)">不同讲不能挪位置：先在课程库切到「${esc(p.course)}」。</p>`}
    </div>`;
  }

  function ovlHandoff() {
    const mode = state.handoffMode || 'export';
    const head = ovlHeadHtml('接力', '只带位置和没送到的，不带录音');
    const link = handoffLink();
    const pack = SK.packHandoff(state, state.nowMs);
    const t = tally();
    const seg = `<div class="seg mt-8">
      <button data-act="handoffMode" data-k="export" class="${mode === 'export' ? 'on' : ''}">这边 → 那边</button>
      <button data-act="handoffMode" data-k="import" class="${mode === 'import' ? 'on' : ''}">那边 → 这边</button>
    </div>`;
    const ex = `
      <p class="eyebrow mt-16">要带过去的东西</p>
      <div class="card mt-8 tight-pad">
        <p class="body">停在 ${SK.mmss(state.scene.endMs)} · p.${state.scene.currentPage}</p>
        <p class="micro mt-4">待确认 ${t.unknown} 件 · 没送到的改动 ${state.pendingOps} 条（演示占位） · 到期卡 ${due().length} 张</p>
        <p class="micro mt-4">接力包 ${pack.sizeKb.toFixed(1)} KB（不含录音，也不含照片原图）</p>
      </div>
      <p class="eyebrow mt-16">在另一台设备打开这个链接</p>
      <textarea id="handoffText" class="field mt-8" rows="3" readonly style="font-family:ui-monospace,monospace;font-size:11px">${esc(link)}</textarea>
      <div class="row gap-8 mt-10">
        <button class="btn primary" style="flex:1.4" data-act="copy">复制链接</button>
        <button class="btn ghost" style="flex:1" data-act="handoffDownload">存成 .json</button>
      </div>
      <p class="footnote mt-12">另一台设备打开链接后不会自动挪位置：它先给你看会变成什么，你点「接上」才动。</p>`;
    const im = `
      <p class="body mt-16">把另一台设备的接力链接贴到这里，或者选它导出的 .json：</p>
      <textarea id="handoffIn" class="field mt-8" rows="3" placeholder="http://…/#handoff=…" style="font-family:ui-monospace,monospace;font-size:11px">${esc(state.handoffIn || '')}</textarea>
      <div class="row gap-8 mt-10">
        <button class="btn primary" style="flex:1.4" data-act="handoffRead">读一下</button>
        <button class="btn ghost" style="flex:1" data-act="handoffPick">选 .json</button>
      </div>
      <input type="file" id="handoffFile" accept="application/json,.json,.txt" hidden>
      ${handoffPreviewHtml()}
      <p class="footnote mt-12">读一下不会动任何东西；你确认「接上」才会挪到那边的位置。</p>`;
    return { head, body: seg + (mode === 'export' ? ex : im) };
  }

  // ---------------------------------------------------------------- 换设备

  function viewMine() {
    const t = tally();
    // 设置页分组模式（iOS / 微信 / 支付宝同款）：数据概览在上，功能按「数据 / 学习 / 帮助」分三组，
    // 每组一个标题 + 一张卡片；一屏能扫完，不再是一长条扁平列表。
    const row = (iconId, tileCls, title, micro, attrs) =>
      `<button class="listrow" ${attrs}>
        <span class="tile-icon ${tileCls}">${icon(iconId)}</span>
        <span class="grow stack gap-2" style="align-items:flex-start"><span class="body">${title}</span><span class="micro">${micro}</span></span>
        <span class="chev">${icon('chev')}</span>
      </button>`;

    return `
      <p class="eyebrow">我的</p>

      <div class="card mine-stats mt-12">
        <div class="mine-stats-grid">
          <div class="mine-stat">
            <span class="mine-stat-num">${state.lectures.length}</span>
            <span class="mine-stat-label">讲课程</span>
          </div>
          <div class="mine-stat">
            <span class="mine-stat-num">${state.cards.length}</span>
            <span class="mine-stat-label">张复习卡</span>
          </div>
          <div class="mine-stat">
            <span class="mine-stat-num">${due().length}</span>
            <span class="mine-stat-label">张今日到期</span>
          </div>
          <div class="mine-stat">
            <span class="mine-stat-num">${t.unknown}</span>
            <span class="mine-stat-label">条待确认</span>
          </div>
        </div>
        <button class="listrow mine-stats-link" data-act="ovl" data-o="reports">
          <span class="grow body" style="text-align:left">这一讲的数据：听清率、照片覆盖、复习进度</span>
          <span class="chev">${icon('chev')}</span>
        </button>
      </div>

      <p class="eyebrow mt-20">数据与迁移</p>
      <div class="card mt-8 tight-pad">
        ${row('download', 'blue', '导出这一讲', '只有笔记、照片、问题，约 1 KB', 'data-act="export"')}
        ${row('device', '', '接力：在另一台设备接着看', '只带位置、待确认、没送到的改动', 'data-act="import"')}
      </div>

      <p class="eyebrow mt-20">课程管理</p>
      <div class="card mt-8 tight-pad">
        ${row('book', 'blue', '课程库', '共 ' + state.lectures.length + ' 讲 · 切到往讲或新建一讲', 'data-act="ovl" data-o="library"')}
        ${row('timeline', '', '课程表', '导入或添加多门课程，按星期和时间查看', 'data-act="ovl" data-o="timetable"')}
        ${row('plus', '', 'AI 导入 · 图片 / PPT / 语音', state.ingest.saved ? '上次：' + state.ingest.points.length + ' 处重点，今天已排好' : '录进来就划重点，顺手把计划排好', 'data-act="ovl" data-o="ingest"')}
      </div>

      <p class="eyebrow mt-20">帮助与设置</p>
      <div class="card mt-8 tight-pad">
        ${row('question', 'amber', '第一次用？看 30 秒引导', '四步：今天 / 时间轴 / 待确认 / 复习', 'data-act="openGuide"')}
        ${row('question', '', '怎么看这些', '每屏只回答一个问题', 'data-act="ovl" data-o="how"')}
        ${row('gear', '', '设置', '夜间、字号、备份与恢复', 'data-act="ovl" data-o="settings"')}
      </div>

      <p class="footnote mt-16">录音和照片都在本机，不会传出去。只有你按「导出」，才会生成那个小包。</p>
      <p class="footnote mt-8">本机保存：${state.storeBroken ? '关（这个浏览器不让写，关掉无痕模式再试）' : '开 · 刷新不丢'}${state.savedAt ? ' · 上次 ' + hhmm(state.savedAt) : ''}</p>`;
  }

  // ---------------------------------------------------------------- 底栏

  const TABS = [
    { k: 'today', label: '今天', icon: 'home' },
    { k: 'timeline', label: '课表', icon: 'cal' },
    { k: 'check', label: '知识点', icon: 'book' },
    { k: 'review', label: '复习', icon: 'cards' },
    { k: 'mine', label: '我的', icon: 'device' },
  ];
  const TAB_LABEL = { today: '今天', timeline: '课表', check: '知识点', review: '复习', mine: '我的' };

  function renderTabs() {
    const t = tally();
    const knowledgeCount = (Array.isArray(state.segments) ? state.segments : []).filter((s) => s && s.origin === 'ingest').length || (state.ingest && state.ingest.points ? state.ingest.points.length : 0);
    const badges = { check: knowledgeCount, review: due().length };
    $('#tabbar').innerHTML = TABS.map((tb) => {
      const n = badges[tb.k] || 0;
      return `<button class="tab ${state.tab === tb.k ? 'on' : ''}" data-tab="${tb.k}" aria-current="${state.tab === tb.k ? 'page' : 'false'}">
        ${icon(tb.icon)}<span>${tb.label}</span>
        ${n ? `<span class="badge">${n}</span>` : ''}
      </button>`;
    }).join('');
  }

  // ---------------------------------------------------------------- 渲染

  const VIEWS = { today: viewToday, timeline: viewSchedule, check: viewCheck, review: viewReview, mine: viewMine };

  function mountTimetable() {
    const mount = $('#timetableMount');
    if (!mount) return;
    if (window.ShikeTimetable && typeof window.ShikeTimetable.mount === 'function') {
      window.ShikeTimetable.mount(mount, { onOpen: openCourseKnowledge, now: () => state.nowMs });
    } else {
      mount.innerHTML = '<p class="body">课表模块还没加载，请刷新页面再试。</p>';
    }
  }

  function render() {
    $$('.screen').forEach((s) => s.classList.remove('on'));
    const host = $('#s-' + state.tab);
    host.innerHTML = VIEWS[state.tab]();
    host.classList.add('on');
    if (state.tab === 'timeline') mountTimetable();
    $('#view').scrollTop = 0;
    renderTabs();
    // 「记一条」只在今天出现：别的屏正文不该被右下角圆钮压住
    const fab = document.querySelector('.fab');
    if (fab) fab.style.display = state.tab === 'today' ? '' : 'none';
    if (state.overlay) renderOverlay();
    saveSoon();
  }

  // ---------------------------------------------------------------- toast / sheet

  let toastTimer = 0;
  function toast(msg) {
    const box = $('#toast');
    box.textContent = msg;
    box.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('on'), 2200);
  }

  function openSheet(kind) {
    const mask = $('#sheetMask');
    const body = $('#sheetBody');
    if (!mask.classList.contains('on')) rememberFocus();
    clearPendingAudio(); // 换面板时不把上一段录音悄悄挂到别的笔记上

    // 上课堂：三个圆钮，和参照图里录音页那三个一致 —— 记一句 / 拍板书 / 丢问号
    if (kind === 'capture') {
      body.innerHTML = `
        <div class="handle"></div>
        <div class="row between">
          <p class="eyebrow">上课堂 · 正在听</p>
          <span class="pill">${icon('timer')}<b>这一讲</b></span>
        </div>
        <p class="meta mt-4">上课时按需记一句（单段最长 60 秒）；这三件事随时可做，不用掐表。</p>
        <div class="capture-row mt-16">
          <button class="capbtn" data-act="sheetSwitch" data-kind="note"><span class="capcirc">${icon('mic')}</span><span>记一句</span></button>
          <button class="capbtn" data-act="sheetSwitch" data-kind="photo"><span class="capcirc">${icon('camera')}</span><span>拍板书</span></button>
          <button class="capbtn" data-act="sheetSwitch" data-kind="question"><span class="capcirc">${icon('question')}</span><span>丢问号</span></button>
        </div>
        <div class="divline mt-16"></div>
        <div class="row between mt-12">
          <span class="stack gap-4"><span class="meta">记下的每一条都自动带上时刻</span><span class="micro">不用你看表，也不用记页码</span></span>
          <button class="btn ghost-sm" data-act="sheetClose">收起</button>
        </div>`;
      mask.classList.add('on');
      mask.setAttribute('aria-hidden', 'false');
      const first = $('.capbtn', body);
      if (first) setTimeout(() => first.focus(), 0);
      return;
    }

    const presets = {
      note: { title: '记一句', hint: '老师刚才那句话，写下来就行', ph: '例：先把三个条件分清，再做题' },
      question: { title: '丢个问号', hint: '这里没听懂，回头问', ph: '例：为什么 ξ 必须在开区间？' },
      photo: { title: '拍板书', hint: '拍下来就行，页码和时刻系统自己记', ph: '' },
    };
    const p = presets[kind];
    body.innerHTML = `
      <div class="handle"></div>
      <p class="eyebrow">${esc(p.title)}</p>
      <p class="meta mt-4">${esc(p.hint)}</p>
      ${
        kind === 'photo'
          ? `<input id="photoFile" type="file" accept="image/*" capture="environment" hidden>
             <button class="btn ghost mt-12" style="width:100%;height:96px" data-act="pickPhoto">${icon('camera')} 拍一张 / 从相册选一张</button>
             <img id="photoPreview" class="photo-prev mt-10" alt="刚选的照片" hidden>
             <p class="micro mt-8">没有相机也行：相册里选一张。缩略图只留在这台设备上，不上传。</p>`
          : `<textarea class="field mt-12" rows="3" placeholder="${esc(p.ph)}"></textarea>
             ${
               kind === 'note'
                 ? `<div class="row between mt-10">
                      <button class="btn ghost-sm" id="recBtn" data-act="recToggle">${icon('mic')} 录一句</button>
                      <span class="micro" id="recState">最多 60 秒 · 不保存原声</span>
                    </div>
                    <div class="row gap-8 mt-8" id="recTools" style="display:none">
                      <button class="btn ghost-sm" id="recPlay" data-act="recPlay">${icon('play')} 试听</button>
                      <button class="btn ghost-sm" id="recAsr" data-act="recAsr">${icon('spark')} 转文字</button>
                    </div>`
                 : ''
             }`
      }
      <div class="row gap-8 mt-16">
        <button class="btn ghost" style="flex:1" data-act="sheetClose">取消</button>
        <button class="btn primary" style="flex:1.4;height:44px" data-act="sheetOk" data-kind="${kind}">${kind === 'photo' ? '确认这一页' : '记下'}</button>
      </div>
      <p class="footnote mt-12">${kind === 'photo' ? '页码和时刻系统自己记，你不用掐表' : '时刻会自动记上，你不用看表'}</p>`;
    mask.classList.add('on');
    mask.setAttribute('aria-hidden', 'false');
    const ta = $('textarea', body);
    if (ta) setTimeout(() => ta.focus(), 40);
  }

  // 拍板书 / 录音：用的是这台设备真的相机和麦克风，不再画一张占位缩略图
  let pendingPhoto = null;
  let pendingAudio = null;
  let rec = null;
  let recStarting = 0;
  let recStartToken = 0;
  let recPlayer = null;
  let recPlayToken = 0;
  let recAsrBusy = false;
  let recAsrToken = 0;
  let recAsrController = null;

  /** 选到的照片 → 缩到 900px 的 JPEG，只留在这台设备上 */
  function loadPhoto(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * k));
        cv.height = Math.max(1, Math.round(img.height * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        setPendingPhoto(cv.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => toast('这张图读不出来，换一张试试');
      img.src = String(rd.result);
    };
    rd.onerror = () => toast('没读到文件，再选一次');
    rd.readAsDataURL(file);
  }

  function setPendingPhoto(dataUrl) {
    pendingPhoto = dataUrl;
    const pv = $('#photoPreview');
    if (pv) {
      pv.src = pendingPhoto;
      pv.hidden = false;
    }
    toast('照片已选好（缩略图 ' + Math.max(1, Math.round(pendingPhoto.length / 1024)) + ' KB）');
  }

  function setRecState(txt) {
    const el = $('#recState');
    if (el) el.textContent = txt;
  }

  /** 录音只在这张面板里可试听/转文字；保存后只留文字记录，原声不落盘 */
  function setRecPlayLabel(t) {
    const b = $('#recPlay');
    if (b) b.innerHTML = icon('play') + ' ' + t;
  }

  function stopPlayback() {
    recPlayToken += 1;
    const player = recPlayer;
    recPlayer = null; // 换下一段试听时旧播放器的事件必须彻底失效，否则迟到的 error/ended 会误停新的一段
    if (player) {
      player.onended = null;
      player.onerror = null;
      try { player.pause(); } catch { /* noop */ }
      player.removeAttribute('src');
      try { player.load(); } catch { /* noop */ }
    }
    setRecPlayLabel('试听');
  }

  function cancelRecStart() {
    recStartToken += 1;
    recStarting = 0;
    if (!rec) restoreRecBtn();
  }

  /** 录音按钮回到可再发起的文案：已经有一段待处理录音时是「重录」，否则是「录一句」。 */
  function restoreRecBtn() {
    const btn = $('#recBtn');
    if (!btn) return;
    btn.disabled = false;
    btn.innerHTML = icon('mic') + (pendingAudio && pendingAudio.blob ? ' 重录' : ' 录一句');
  }

  function resetRecUi() {
    const btn = $('#recBtn');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = icon('mic') + ' 录一句';
    }
    const asr = $('#recAsr');
    if (asr) {
      asr.disabled = false;
      asr.innerHTML = icon('spark') + ' 转文字';
    }
    const tools = $('#recTools');
    if (tools) tools.style.display = 'none';
    setRecState('最多 60 秒 · 不保存原声');
  }

  /** 按「是否已经有一段待处理录音」把按钮与试听/转文字入口摆回一致状态；返回是否保留了旧录音。 */
  function syncRecUi() {
    if (!(pendingAudio && pendingAudio.blob)) {
      resetRecUi();
      return false;
    }
    restoreRecBtn();
    const asr = $('#recAsr');
    if (asr && !recAsrBusy) {
      asr.disabled = false;
      asr.innerHTML = icon('spark') + ' 转文字';
    }
    const tools = $('#recTools');
    if (tools) tools.style.display = '';
    setRecPlayLabel('试听');
    return true;
  }

  function abortRec() {
    if (!rec) return;
    const r = rec;
    rec = null;
    clearInterval(r.timer);
    r.mr.onstop = null;
    r.mr.onerror = null;
    if (r.onTrackEnded) r.stream.getTracks().forEach((track) => track.removeEventListener('ended', r.onTrackEnded));
    try { r.mr.stop(); } catch { /* noop */ }
    r.stream.getTracks().forEach((x) => x.stop());
    // 录音被打断时上一段已经录好的内容仍然可用：不能把试听/转文字入口收走。
    syncRecUi();
  }

  function abortRecOnPageHide(force = false) {
    // pagehide 发生时 visibilityState 仍可能是 visible；它也必须释放对象 URL 和播放器。
    if (!force && document.visibilityState !== 'hidden') return;
    cancelRecStart();
    abortRec();
    if (recAsrController && typeof recAsrController.abort === 'function') recAsrController.abort();
    recAsrController = null;
    recAsrToken += 1;
    recAsrBusy = false;
    stopPlayback();
    if (pendingAudio && pendingAudio.url) URL.revokeObjectURL(pendingAudio.url);
    pendingAudio = null;
    resetRecUi();
    if (!force && document.visibilityState === 'hidden') toast('页面离开了，未保存的录音已释放');
  }

  function clearPendingAudio() {
    cancelRecStart();
    abortRec();
    if (recAsrController && typeof recAsrController.abort === 'function') recAsrController.abort();
    recAsrController = null;
    recAsrToken += 1;
    recAsrBusy = false;
    stopPlayback();
    if (pendingAudio && pendingAudio.url) URL.revokeObjectURL(pendingAudio.url);
    pendingAudio = null;
    resetRecUi();
  }

  function togglePlayRec() {
    if (!pendingAudio || !pendingAudio.blob) {
      toast('先录一句');
      return;
    }
    if (!pendingAudio.url) pendingAudio.url = URL.createObjectURL(pendingAudio.blob);
    if (recPlayer && !recPlayer.paused) {
      stopPlayback();
      return;
    }
    // 每次试听都用一个全新的 Audio：旧的 error / ended 迟到时既碰不到新实例，也改不了当前按钮。
    if (recPlayer) {
      try { recPlayer.pause(); } catch { /* noop */ }
      recPlayer.onended = null;
      recPlayer.onerror = null;
    }
    const audio = pendingAudio;
    const playToken = ++recPlayToken;
    const player = new Audio();
    recPlayer = player;
    player.__shikePlayToken = playToken;
    player.onended = () => {
      if (recPlayer !== player || playToken !== recPlayToken) return;
      recPlayer = null;
      try { player.removeAttribute('src'); } catch { /* noop */ }
      setRecPlayLabel('试听');
    };
    player.onerror = () => {
      if (recPlayer !== player || playToken !== recPlayToken || !pendingAudio) return;
      stopPlayback();
      setRecState('浏览器解不开这段录音；仍可转文字或重录');
      toast('试听格式不受支持；仍可转文字或重录');
    };
    player.src = audio.url;
    player.currentTime = 0;
    player.play()
      .then(() => {
        if (recPlayer === player && playToken === recPlayToken && pendingAudio === audio && $('#sheetMask').classList.contains('on')) setRecPlayLabel('停');
      })
      .catch(() => {
        if (recPlayer !== player || playToken !== recPlayToken || pendingAudio !== audio) return;
        stopPlayback();
        toast('试听没成，可以重录或转文字');
      });
  }

  async function transcribeRec() {
    if (recAsrBusy) return;
    if (!pendingAudio || !pendingAudio.blob) {
      toast('先录一句');
      return;
    }
    if (!window.ShikeRecog) {
      toast('识别层没加载；写字一样能记');
      return;
    }
    const audio = pendingAudio;
    const op = ++recAsrToken;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    recAsrController = controller;
    const btn = $('#recAsr');
    const oldHtml = btn ? btn.innerHTML : '';
    recAsrBusy = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '在听写…';
    }
    setRecState('正在本机听写…');
    try {
      const r = await window.ShikeRecog.asrBlob(audio.blob, (part) => {
        if (op === recAsrToken && part && pendingAudio === audio) setRecState('正在听：' + part.slice(-20));
      }, { signal: controller ? controller.signal : null });
      if (op !== recAsrToken || pendingAudio !== audio) return;
      const ta = $('#sheetBody textarea');
      if (r.text) {
        if (ta) {
          const cur = ta.value.trim();
          ta.value = cur ? cur + '\n' + r.text : r.text;
          ta.focus();
        }
        toast('转好了 · 错字按原文改一下');
        setRecState(Math.round(audio.sec) + ' 秒 · 已转文字');
      } else {
        toast('没听出文字：可以重录，或直接写一句');
        setRecState(Math.round(audio.sec) + ' 秒 · 这次没听出文字');
      }
    } catch (e) {
      if (op !== recAsrToken || (e && e.name === 'AbortError')) return;
      const msg = String((e && e.message) || '听写出错').slice(0, 40);
      toast('转文字没成：' + msg);
      if (pendingAudio === audio) setRecState('转文字没成，录音还在，可以重试或手写');
    } finally {
      if (op === recAsrToken) {
        recAsrBusy = false;
        recAsrController = null;
      }
      if (btn && document.body.contains(btn) && op === recAsrToken) {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
      }
    }
  }

  /** 真的录一小段：停下后可在本机试听/转文字；原声不保存，把要留的写进文字里 */
  async function toggleRec() {
    const btn = $('#recBtn');
    if (rec) {
      const r = rec;
      // 已经在收尾（用户双击「停」/ 定时器已触发 stop）：再调一次 stop() 会抛 InvalidStateError，
      // catch 里会把 onstop 摘掉并丢掉这一段，所以这里必须直接返回。
      if (r.stopping || !r.mr || r.mr.state === 'inactive') {
        setRecState('正在收尾…');
        return;
      }
      r.stopping = true;
      if (btn) btn.textContent = '收尾…';
      try {
        r.mr.stop();
      } catch {
        r.stopping = false;
        abortRec();
        setRecState('录不了，写字也行');
      }
      return;
    }
    if (recStarting) {
      cancelRecStart();
      setRecState('麦克风请求已取消');
      return;
    }
    if (!window.MediaRecorder) {
      toast('这个浏览器没有录音接口；写字一样能记');
      return;
    }
    if (!window.isSecureContext) {
      toast('麦克风需要安全页面：请用 HTTPS 或 localhost 打开；也可以直接写字');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      toast('当前页面拿不到麦克风接口；请用 HTTPS 或 localhost 打开，或直接写字');
      return;
    }
    if (recAsrBusy) {
      toast('正在转文字，等一下再录');
      return;
    }
    const request = ++recStartToken;
    recStarting = request;
    if (btn) {
      btn.disabled = false; // 权限提示可能停留一会，保留「取消请求」入口。
      btn.textContent = '取消请求';
    }
    setRecState('等待麦克风权限…');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      if (request !== recStartToken || recStarting !== request) return;
      recStarting = 0;
      // 失败后按钮必须回到可再发起的文案：否则它会一直停在「取消请求」，再点一次也只是重复请求。
      if (btn && document.body.contains(btn)) restoreRecBtn();
      const name = String((e && e.name) || '');
      if (!window.isSecureContext) toast('麦克风需要 HTTPS 或 localhost；也可以直接写字');
      else if (name === 'NotAllowedError' || name === 'SecurityError') toast('麦克风权限被拒绝：在地址栏允许后再试，或直接写字');
      else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') toast('没有找到麦克风；检查设备后再试，或直接写字');
      else if (name === 'NotReadableError' || name === 'TrackStartError') toast('麦克风正被其他应用占用；关掉后再试，或直接写字');
      else toast('麦克风没能启动：' + String((e && e.message) || '请检查设备与权限').slice(0, 32));
      setRecState('最多 60 秒 · 不保存原声');
      return;
    }
    const sheet = $('#sheetMask');
    const stillHere = request === recStartToken && recStarting === request &&
      document.visibilityState !== 'hidden' && sheet && sheet.classList.contains('on') &&
      $('#recBtn') === btn && document.body.contains(btn);
    if (!stillHere) {
      stream.getTracks().forEach((x) => x.stop());
      if (request === recStartToken) recStarting = 0;
      return;
    }
    recStarting = 0;
    if (btn) btn.disabled = false;

    const preferred = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
    const supported = typeof MediaRecorder.isTypeSupported === 'function'
      ? preferred.filter((mime) => { try { return MediaRecorder.isTypeSupported(mime); } catch { return false; } })
      : preferred;
    // 某些浏览器 isTypeSupported() 会报支持，但实际 start() 仍会因轨道/编码器状态失败。
    // 每个候选都走“构造 + start”，失败后清掉当前 recorder，再尝试下一个编码。
    const candidates = supported.map((mime) => ({ mimeType: mime })).concat([null]);
    const chunks = [];
    const tools = $('#recTools');
    const r = { mr: null, t0: 0, stream, timer: 0, stopping: false };
    const onTrackEnded = () => {
      if (rec !== r) return;
      abortRec();
      toast('麦克风连接断了；检查设备后重录，或直接写字');
      setRecState('麦克风已断开，请重录或直接写字');
    };
    r.onTrackEnded = onTrackEnded;
    stream.getTracks().forEach((track) => track.addEventListener('ended', onTrackEnded, { once: true }));
    const onData = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    const onError = (e) => {
      if (rec !== r) return;
      abortRec();
      const reason = e && e.error && e.error.name;
      toast(reason === 'NotReadableError' ? '麦克风中断了；检查设备后重录' : '录音中断了，请重试或直接写字');
    };
    const onStop = () => {
      clearInterval(r.timer);
      if (r.onTrackEnded) stream.getTracks().forEach((track) => track.removeEventListener('ended', r.onTrackEnded));
      stream.getTracks().forEach((x) => x.stop());
      if (rec !== r) return;
      rec = null;
      const recorder = r.mr;
      const firstTyped = chunks.find((c) => c && c.type);
      const type = (firstTyped && firstTyped.type) || (recorder && recorder.mimeType) || '';
      const blob = type ? new Blob(chunks, { type }) : new Blob(chunks);
      if (!blob.size) {
        resetRecUi();
        setRecState('没有收到录音数据，请重新录一次');
        toast('这次没有录到声音，请检查麦克风后重录');
        return;
      }
      const sec = Math.max(0.1, (Date.now() - r.t0) / 1000);
      const bars = Math.min(12, Math.max(6, Math.round(sec)));
      pendingAudio = {
        sec: Math.round(sec * 10) / 10,
        peaks: Array.from({ length: bars }, () => 3 + Math.round(Math.random() * 6)),
        blob,
      };
      if (btn) btn.innerHTML = icon('mic') + ' 重录';
      setRecState(Math.round(sec) + ' 秒 · 可试听或转文字');
      if (tools) tools.style.display = '';
      toast('录音备好了：可「转文字」或「试听」，再按「记下」');
    };
    let started = false;
    let candidateIndex = 0;
    while (!started && candidateIndex < candidates.length) {
      const options = candidates[candidateIndex++];
      let candidate = null;
      try { candidate = options ? new MediaRecorder(stream, options) : new MediaRecorder(stream); } catch { /* 试下一个编码 */ }
      if (!candidate) continue;
      r.mr = candidate;
      candidate.ondataavailable = onData;
      candidate.onerror = onError;
      candidate.onstop = onStop;
      rec = r;
      try {
        candidate.start();
        // start() 期间轨道可能已断开并触发了 onTrackEnded → abortRec()；此时不能算“已经在录”。
        const alive = rec === r && r.mr === candidate &&
          stream.getTracks().every((track) => track.readyState !== 'ended');
        if (!alive) {
          if (rec === r) rec = null;
          candidate.ondataavailable = null;
          candidate.onerror = null;
          candidate.onstop = null;
          try { if (candidate.state === 'recording') candidate.stop(); } catch { /* noop */ }
          r.mr = null;
          chunks.length = 0;
          continue;
        }
        r.t0 = Date.now();
        started = true;
      } catch {
        if (rec === r) rec = null;
        candidate.ondataavailable = null;
        candidate.onerror = null;
        candidate.onstop = null;
        try { if (candidate.state === 'recording') candidate.stop(); } catch { /* noop */ }
        r.mr = null;
        chunks.length = 0;
      }
    }
    if (!started) {
      if (r.onTrackEnded) stream.getTracks().forEach((track) => track.removeEventListener('ended', r.onTrackEnded));
      stream.getTracks().forEach((x) => x.stop());
      rec = null;
      // 所有编码都试过了仍然起不来：按钮必须回到可再发起的文案（不能停在「取消请求」）。
      // 这里不能 resetRecUi()：上一段已录好的 pendingAudio 还在，试听/转文字入口不能被收走。
      restoreRecBtn();
      toast('录音格式不兼容或麦克风状态已变；可换 Edge / Chrome，或直接写字');
      setRecState(pendingAudio && pendingAudio.blob
        ? '新一段没启动；上一段还在，可试听或转文字，也可重录'
        : '录音没启动，请检查麦克风或重试');
      return;
    }
    stopPlayback();
    if (pendingAudio && pendingAudio.url) URL.revokeObjectURL(pendingAudio.url);
    pendingAudio = null;
    if (tools) tools.style.display = 'none';
    if (btn) btn.innerHTML = '停';
    setRecState('正在录 · 0 秒（到 60 秒自动停）');
    // 兜底：start() 成功判定之后若仍被同步打断（rec 已不是 r / 轨道已断），不能再建一个永不清除的 interval。
    if (rec !== r || stream.getTracks().some((track) => track.readyState === 'ended')) {
      clearInterval(r.timer);
      r.timer = 0;
      if (rec === r) rec = null;
      stream.getTracks().forEach((x) => x.stop());
      restoreRecBtn();
      setRecState('麦克风已断开，请重录或直接写字');
      return;
    }
    r.timer = setInterval(() => {
      if (rec !== r) return;
      const s = (Date.now() - r.t0) / 1000;
      setRecState('正在录 · ' + Math.round(s) + ' 秒（到 60 秒自动停）');
      if (s >= 60 && !r.stopping && r.mr && r.mr.state === 'recording') {
        clearInterval(r.timer);
        r.stopping = true;
        try { r.mr.stop(); } catch { r.stopping = false; abortRec(); }
      }
    }, 250);
  }

  function closeSheet() {
    const mask = $('#sheetMask');
    mask.classList.remove('on');
    mask.setAttribute('aria-hidden', 'true');
    clearPendingAudio();
    pendingPhoto = null;
    restoreFocus();
  }

  // ---------------------------------------------------------------- 交互

  function setTab(k) {
    if (!VIEWS[k]) return;
    // 底栏永远可点：点哪一屏就把还开着的二级页收掉
    if (state.overlay) {
      if (state.overlay === 'ingest' && (ingestRunBusy || ingestReadHandles.size)) cancelIngRun();
      state.overlay = null;
      state.qFocus = false;
      renderOverlay();
    }
    state.tab = k;
    if (k !== 'timeline') state.railShown = 8;
    state.filter = state.filter || 'all';
    render();
  }

  function logDecision(c, act) {
    const titles = { pass: '采纳', fail: '删掉', skip: '跳过', undo: '撤销' };
    state.log.push({ id: c.id, act, title: titles[act] + '：' + c.title, at: '刚刚' });
  }

  document.addEventListener('visibilitychange', () => {
    abortRecOnPageHide(false);
    if (document.visibilityState === 'hidden' && (ingestRunBusy || ingestReadHandles.size)) cancelIngRun();
  });
  window.addEventListener('pagehide', () => {
    abortRecOnPageHide(true);
    if (ingestRunBusy || ingestReadHandles.size) cancelIngRun();
  });

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tab],[data-act],[data-go],[data-card]');
    if (!t) {
      if (ev.target.id === 'sheetMask') closeSheet();
      return;
    }

    if (t.dataset.tab) {
      setTab(t.dataset.tab);
      return;
    }

    if (t.dataset.go) {
      // 搜索结果的「跳过去」：先收二级页，再切屏；去课程库的还要带着展开那一讲
      if (t.dataset.act === 'hit') {
        const go = t.dataset.go;
        if (go === 'library' && t.dataset.lec) {
          state.openLecture = t.dataset.lec;
          openOverlay('library');
        } else if (go === 'timeline') {
          closeOverlay();
          openOverlay('timeline');
        } else {
          closeOverlay();
          setTab(go);
          toast('已切到「' + (TAB_LABEL[go] || go) + '」');
        }
        return;
      }
      // 「排给你」里的箭头：去的是浮层页（导入结果），不是底部那几屏
      if (t.dataset.act === 'go' && t.dataset.go === 'ingest') {
        openOverlay('ingest');
        return;
      }
      setTab(t.dataset.go);
      return;
    }

    const act = t.dataset.act;
    const id = t.dataset.id;

    if (act === 'go') {
      // 时间轴现在是二级页：任何「回看时间轴」都开浮层，不动底栏
      if (t.dataset.go === 'timeline') {
        openOverlay('timeline');
        return;
      }
      setTab(t.dataset.go);
      return;
    }

    if (act === 'todo') {
      const td = state.todos.find((x) => x.id === id);
      state.todoDone[id] = !state.todoDone[id];
      render();
      toast(state.todoDone[id] ? '做完了：' + td.text.slice(0, 10) + '…' : '又放回未完成');
      return;
    }

    if (act === 'ingPickQuick') {
      // 如果用户从引导页点击导入按钮，标记为已看过引导
      if (!state.seenGuide) {
        state.seenGuide = true;
        saveSoon();
      }
      const inp = $('#ingFile');
      const kind = t.dataset.kind || 'all';
      if (!inp) {
        toast('这个浏览器不能选文件；可打开「导入材料」再试');
        return;
      }
      inp.accept = kind === 'photo' ? ING_IMAGE_ACCEPT : kind === 'audio' ? ING_AUDIO_ACCEPT : ING_PPT_ACCEPT;
      inp.multiple = true;
      inp.click();
      return;
    }

    if (act === 'ingSrc') {
      state.ingest.src = t.dataset.k || 'all';
      renderOverlay();
      return;
    }

    if (act === 'ingStart') {
      ingScan(true);
      return;
    }

    if (act === 'ingAgain') {
      if (state.ingest.demo === false && (state.ingest.real || []).length) {
        if (!(state.ingest.real || []).some((f) => f.blob)) {
          toast('刷新后原文件不在内存里，请点「重新导入」再识别');
          resetImportPicker();
          return;
        }
        ingRealRun();
        return;
      }
      ingScan(state.ingest.demo !== false);
      return;
    }

    if (act === 'ingAccept') {
      if (!state.ingest.demo) {
        const photos = (state.ingest.real || []).filter((f) => f.kind === 'photo');
        if (!state.ingest.saved) {
          photos.forEach((f) => {
            state.anchors.push({ tMs: state.scene.endMs, page: 0, src: 'photo', thumb: f.thumb || '', label: f.name });
            state.pendingOps += 1;
          });
        }
        state.ingest.saved = true;
        state.ingest.batchId = state.ingest.batchId || newIngestBatch();
        projectIngest();
        saveSoon();
        closeOverlay();
        setTab('check');
        const chars = (state.ingest.texts || []).reduce((n, t) => n + t.text.replace(/\s/g, '').length, 0);
        toast(
          chars
            ? `收下了：认出 ${chars} 字、${(state.ingest.points || []).length} 处重点，已放进知识点`
            : photos.length
              ? `收下了：${photos.length} 张照片钉在 ${SK.mmss(state.scene.endMs)}`
              : '材料记在这一讲了；这份没读出文字',
        );
        render();
        return;
      }
      state.ingest.saved = true;
      state.ingest.batchId = state.ingest.batchId || newIngestBatch();
      projectIngest();
      saveSoon();
      closeOverlay();
      setTab('check');
      toast('收下了：' + state.ingest.points.length + ' 处重点（演示材料）已放进知识点');
      return;
    }

    if (act === 'ingPick' || act === 'pickPhoto') {
      const inp = act === 'pickPhoto' ? $('#photoFile') : $('#ingFile');
      if (inp) {
        if (act === 'ingPick') resetImportPicker();
        inp.click();
        return;
      }
      toast(act === 'pickPhoto' ? '这个浏览器不能选照片；用文字记也行' : '这个浏览器不能选文件');
      return;
    }

    if (act === 'ingStartReal') {
      ingRealRun();
      return;
    }

    if (act === 'recToggle') {
      toggleRec();
      return;
    }

    if (act === 'recPlay') {
      togglePlayRec();
      return;
    }

    if (act === 'recAsr') {
      transcribeRec();
      return;
    }

    if (act === 'ingDismiss') {
      state.ingest.saved = false;
      render();
      toast('这条提醒收起来了，重点还在知识点里');
      return;
    }

    if (act === 'knowledgeFilter') {
      state.knowledge.filter = ['all', 'photo', 'voice', 'ppt'].includes(t.dataset.k) ? t.dataset.k : 'all';
      render();
      return;
    }

    if (act === 'knowledgeCourseClear') {
      state.knowledge = { ...(state.knowledge || {}), course: '' };
      render();
      return;
    }

    if (act === 'knowledgeReset') {
      state.knowledge = { ...(state.knowledge || {}), q: '', filter: 'all', course: '' };
      render();
      return;
    }

    if (act === 'knowledgeOpen') {
      const i = Number(t.dataset.i);
      if (!Number.isFinite(i)) return;
      const row = knowledgeRows()[i];
      if (!row) return;
      state.explain = { i, id: String(row.id), token: Date.now() + '-' + i, pending: true, a: null, log: [], busy: false, q: '' };
      openOverlay('explain');
      explainGo();
      return;
    }

    if (act === 'explainSend') {
      const inp = $('#explainInput');
      const q = (inp && inp.value || '').trim();
      if (!q) {
        toast('先写一句要问的');
        return;
      }
      explainGo(q);
      return;
    }

    if (act === 'explainSeed') {
      explainGo(t.dataset.q || '');
      return;
    }

    if (act === 'explainClear') {
      if (!state.explain) return;
      state.explain.log = [];
      state.explain.q = '';
      renderOverlay();
      return;
    }

    if (act === 'filter') {
      state.filter = t.dataset.k;
      render();
      return;
    }

    if (act === 'pass' || act === 'fail' || act === 'skip') {
      const c = state.checklist.find((x) => x.id === id);
      if (!c) return;
      c.state = act;
      c.log = act;
      logDecision(c, act);
      if (act === 'fail') state.trash = [{ id: c.id, title: c.title, kind: '待确认', at: '刚刚' }].concat(state.trash.filter((x) => x.id !== c.id));
      if (act !== 'fail') state.trash = state.trash.filter((x) => x.id !== c.id);
      render();
      const msg = act === 'pass' ? '采纳：' + c.title.slice(0, 12) + '…' : act === 'fail' ? '已删掉这一条' : '已标为「改到别处」';
      toast(msg + ' · 可撤销');
      return;
    }

    if (act === 'undo') {
      const c = state.checklist.find((x) => x.id === id);
      if (!c) return;
      c.state = 'unknown';
      c.log = null;
      state.trash = state.trash.filter((x) => x.id !== id);
      state.log = state.log.filter((l) => l.id !== id || l.act === 'undo');
      logDecision(c, 'undo');
      render();
      toast('已撤销，回到待确认');
      return;
    }

    if (act === 'flip') {
      state.flipped[id] = !state.flipped[id];
      render();
      return;
    }

    if (act === 'grade') {
      const c = state.cards.find((x) => x.id === id);
      if (!c) return;
      const ok = t.dataset.ok;
      if (ok === '2') {
        // 有点难：不升盒，按本盒间隔重排（与 Leitner 的「刚够」档一致）
        c.dueInMs = SK.BOX_DAYS[c.box - 1] * SK.DAY;
        c.dueMs = state.nowMs + c.dueInMs;
        c.graded = '有点难';
        toast('留在第 ' + c.box + ' 盒：' + SK.until(c.dueMs, state.nowMs));
      } else {
        SK.grade(c, ok === '1', state.nowMs);
        c.graded = ok === '1' ? '记得' : '忘了';
        toast((ok === '1' ? '升到第 ' : '打回第 ') + c.box + ' 盒：' + SK.until(c.dueMs, state.nowMs));
      }
      state.flipped[id] = false;
      render();
      return;
    }

    if (act === 'net') {
      state.network = t.dataset.k;
      const tier = state.networkTiers[state.network];
      if (state.network === 'offline') state.pendingOps = Math.max(state.pendingOps, 3);
      if (state.network === 'online') state.pendingOps = 0;
      render();
      toast(tier.label + '：' + tier.text.split('：')[0]);
      return;
    }

    if (act === 'handoff') {
      state.handoffMode = 'export';
      openOverlay('handoff');
      return;
    }

    if (act === 'handoffDownload') {
      state.handoffDone = true;
      const pack = SK.packHandoff(state, state.nowMs);
      download('shike-handoff-' + state.course.title + '.json', pack.json);
      render();
      toast('接力包已存成文件 · ' + pack.sizeKb.toFixed(1) + ' KB');
      return;
    }

    if (act === 'import') {
      state.handoffMode = 'import';
      state.handoffPreview = null;
      state.handoffIn = '';
      openOverlay('handoff');
      return;
    }

    if (act === 'handoffMode') {
      state.handoffMode = t.dataset.k === 'import' ? 'import' : 'export';
      state.handoffPreview = null;
      renderOverlay();
      return;
    }

    if (act === 'handoffPick') {
      const f = $('#handoffFile');
      if (f) f.click();
      return;
    }

    if (act === 'handoffRead') {
      const box = $('#handoffIn');
      state.handoffIn = box ? box.value : '';
      state.handoffPreview = decodeHandoff(state.handoffIn);
      renderOverlay();
      if (state.handoffPreview.ok) toast('读到了：停在 ' + state.handoffPreview.preview.at);
      else toast(state.handoffPreview.why);
      return;
    }

    if (act === 'handoffReset') {
      state.handoffPreview = null;
      state.handoffIn = '';
      renderOverlay();
      return;
    }

    if (act === 'handoffApply') {
      const r = applyHandoff(state.handoffIn || handoffLink());
      if (!r.ok) {
        state.handoffPreview = r;
        renderOverlay();
        toast(r.why);
        return;
      }
      closeOverlay();
      toast('接上了：停在 ' + SK.mmss(state.scene.endMs) + ' · p.' + state.scene.currentPage);
      return;
    }

    if (act === 'copy') {
      const link = handoffLink();
      const done = () => toast('接力链接已复制 · 打开就能接上');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(done, () => {
          const box = $('#handoffText');
          if (box) box.select();
          toast('浏览器不让自动复制：链接已选中，按 Ctrl+C');
        });
      } else {
        const box = $('#handoffText');
        if (box) box.select();
        toast('浏览器不让自动复制：链接已选中，按 Ctrl+C');
      }
      return;
    }

    if (act === 'export') {
      exportAll();
      return;
    }

    if (act === 'insert' || act === 'capture') {
      // 右下角「记一条」：拍板书 / 记一条 / 出节课
      openSheet('capture');
      return;
    }

    if (act === 'sheetSwitch') {
      openSheet(t.dataset.kind);
      return;
    }

    if (act === 'sheetClose') {
      closeSheet();
      return;
    }

    if (act === 'sheetOk') {
      const kind = t.dataset.kind;
      const ta = $('#sheetBody textarea');
      const text = ta ? ta.value.trim() : '';
      if (kind === 'photo') {
        // 没有真照片就不钉锚点：宁可让人再拍一次，也不拿占位图冒充板书
        if (!pendingPhoto) {
          toast('先拍一张、或从相册选一张');
          return;
        }
        const shot = pendingPhoto;
        closeSheet();
        const page = state.scene.currentPage + 1;
        state.anchors.push({ tMs: state.scene.endMs, page, src: 'photo', thumb: shot });
        state.scene.currentPage = page;
        state.pendingOps += 1;
        render();
        toast(`已钉在 ${SK.mmss(state.scene.endMs)} · p.${page}（缩略图 ${Math.max(1, Math.round(shot.length / 1024))} KB）`);
      } else if (kind === 'question') {
        closeSheet();
        state.questions.push(text || '（刚记的问号）这里没听懂');
        render();
        toast('问号已记下，进「复习」里等回答');
      } else {
        if (rec) {
          toast('先按「停」再记下这一段');
          return;
        }
        if (recAsrBusy) {
          toast('正在转文字，等一会儿再记下');
          return;
        }
        const audio = pendingAudio;
        if (!text && !audio) {
          toast('写一句，或点「录一句」');
          return;
        }
        const note = {
          id: 'n' + Date.now(),
          tMs: state.scene.endMs,
          at: SK.mmss(state.scene.endMs),
          text: text || '（' + Math.round(audio.sec) + ' 秒录音，未转文字；原声不保存）',
        };
        if (audio) {
          note.sec = audio.sec;
          note.peaks = audio.peaks;
        }
        closeSheet();
        state.notes.push(note);
        state.pendingOps += 1;
        render();
        toast(note.sec ? `已记下（录音 ${Math.round(note.sec)} 秒，原声不保存）` : '已记一句');
      }
      return;
    }

    if (act === 'ovl') {
      // 如果用户从引导页点击任何按钮，标记为已看过引导
      if (!state.seenGuide) {
        state.seenGuide = true;
        saveSoon();
      }
      openOverlay(t.dataset.o);
      // 每次打开「问这一讲」都重新探一次：服务可能刚起来、也可能刚停（状态不缓存）
      if (t.dataset.o === 'ask' && state.qa.status !== 'ready') qaProbe();
      return;
    }

    if (act === 'ovlClose') {
      closeOverlay();
      return;
    }

    if (act === 'qKind') {
      state.qKind = t.dataset.k;
      renderOverlay();
      return;
    }

    if (act === 'hit') {
      const go = t.dataset.go;
      const lec = t.dataset.lec;
      if (go === 'library' && lec) {
        state.openLecture = lec;
        openOverlay('library');
        return;
      }
      if (go === 'timeline') {
        closeOverlay();
        openOverlay('timeline');
        return;
      }
      closeOverlay();
      setTab(go);
      toast('已切到「' + (TAB_LABEL[go] || go) + '」');
      return;
    }

    if (act === 'askSend') {
      const inp = $('#askInput');
      const q = (inp && inp.value || '').trim();
      if (!q) {
        toast('先写一句要问的');
        return;
      }
      askGo(q);
      return;
    }

    if (act === 'askSeed') {
      askGo(t.dataset.q || '');
      return;
    }

    if (act === 'qaRetry') {
      state.qa.note = '';
      qaProbe();
      toast('再试一次：连上就用 AI 答');
      return;
    }

    if (act === 'askClear') {
      state.ask = { q: '', log: [], busy: false };
      renderOverlay();
      return;
    }

    if (act === 'lecToggle') {
      state.openLecture = state.openLecture === id ? null : id;
      renderOverlay();
      return;
    }

    if (act === 'libAdd') {
      const inp = $('#lecTitle');
      const title = (inp && inp.value || '').trim();
      if (!title) {
        toast('先写个讲名，例如「第 8 讲 · 泰勒公式」');
        if (inp) inp.focus();
        return;
      }
      const n = state.lectures.reduce((m, l) => Math.max(m, l.n), 0) + 1;
      const l = { id: 'L' + n + '-' + Date.now().toString(36), n, title: title.replace(/^第\s*\d+\s*讲\s*[·:：]?\s*/, ''), date: '待排', state: 'new', done: 0, cards: 0, checked: 0 };
      state.lectures.push(l);
      state.openLecture = l.id;
      persistPrefs();
      renderOverlay();
      toast('已加进课表：第 ' + n + ' 讲 · 待上');
      return;
    }

    if (act === 'restore') {
      const it = state.trash.find((x) => x.id === id);
      const c = state.checklist.find((x) => x.id === id);
      if (!it || !c) return;
      c.state = 'unknown';
      c.log = null;
      state.trash = state.trash.filter((x) => x.id !== id);
      logDecision(c, 'undo');
      render();
      renderOverlay();
      toast('已恢复，回到待确认');
      return;
    }

    if (act === 'trashPurge') {
      if (!state.trash.length) return;
      const n = state.trash.length;
      const gone = new Set(state.trash.map((x) => x.id));
      state.checklist = state.checklist.filter((x) => !gone.has(x.id));
      state.trash = [];
      render();
      renderOverlay();
      toast('已清空 ' + n + ' 条：清空后不能再撤');
      return;
    }

    if (act === 'setTheme' || act === 'setFs') {
      if (act === 'setTheme') state.prefs.theme = t.dataset.k;
      else state.prefs.fs = t.dataset.k;
      applyPrefs();
      persistPrefs();
      render();
      renderOverlay();
      return;
    }

    if (act === 'sound') {
      state.prefs.sound = !state.prefs.sound;
      applyClockTier();
      persistPrefs();
      render();
      renderOverlay();
      toast(state.prefs.sound ? '提示音开：时基回到声学 0.99' : '提示音关：时基退回系统时间 0.5');
      return;
    }

    if (act === 'backup') {
      doBackup();
      return;
    }

    if (act === 'wipeStore') {
      try {
        localStorage.removeItem(STORE);
      } catch (e) {
        /* 没存过 */
      }
      clearTimetableStore();
      closeOverlay();
      state = initState();
      loadPrefs();
      applyPrefs();
      applyClockTier();
      render();
      toast('本机保存已清空：回到演示初态');
      return;
    }

    if (act === 'pickRestore') {
      const f = $('#restoreFile');
      if (f) f.click();
      else toast('这个浏览器不让选文件');
      return;
    }

    if (act === 'restoreConfirm') {
      const t = state.toRestore || {};
      if (applyBackup(t.text)) {
        state.toRestore = null;
        closeOverlay();
        render();
      } else {
        openOverlay('restoreErr');
      }
      return;
    }

    if (act === 'restoreCancel') {
      state.toRestore = null;
      closeOverlay();
      toast('没有动你的数据');
      return;
    }

    if (act === 'resetDemo') {
      state = initState();
      try {
        localStorage.removeItem('shike.prefs');
        localStorage.removeItem(STORE);
      } catch (e) {
        /* 隐私模式：没有存过就不用清 */
      }
      clearTimetableStore();
      applyPrefs();
      applyClockTier();
      closeOverlay();
      render();
      toast('已恢复演示数据');
      return;
    }

    if (act === 'railMore') {
      state.railShown = (state.railShown || 8) + 8;
      if (state.overlay === 'timeline') renderOverlay();
      else render();
      return;
    }

    if (act === 'openGuide') {
      guideStart();
      return;
    }

    if (act === 'guideNext') {
      guideNext();
      return;
    }

    if (act === 'guideBack') {
      guideBack();
      return;
    }

    if (act === 'guideSkip') {
      guideSkip();
      return;
    }

    if (act === 'newClass') {
      state.tab = 'today';
      openSheet('note');
      toast('新一节课：和上一讲同样的时基');
      return;
    }
  });

  // 时间轴滚到底部自动展开下一批（每批 8 段）；不是一次性画完整节。
  document.addEventListener('scroll', (ev) => {
    const v = ev.target;
    if (!v || v.id !== 'ovlBody' || state.overlay !== 'timeline') return;
    const top = v.scrollTop;
    if (top <= (state.railLastTop || 0)) {
      state.railLastTop = top;
      return;
    }
    state.railLastTop = top;
    if (state.railShown >= state.segments.length) return;
    if (v.scrollHeight - top - v.clientHeight > 240) return;
    state.railShown = Math.min(state.segments.length, state.railShown + 8);
    renderOverlay();
    v.scrollTop = top;
    state.railLastTop = top;
  }, true);

  // 搜索框边打边筛：只重画结果区，不重建输入框（否则光标会掉）
  document.addEventListener('input', (ev) => {
    if (ev.target && ev.target.id === 'qInput') {
      state.q = ev.target.value;
      const box = $('#qResults');
      if (box) box.innerHTML = searchResultsHtml();
    }
    if (ev.target && ev.target.id === 'knowledgeSearch') {
      state.knowledge.q = ev.target.value;
      const host = $('#s-check');
      if (host && state.tab === 'check') host.innerHTML = viewCheck();
    }
  });

  document.addEventListener('change', (ev) => {
    if (!ev.target) return;
    if (ev.target.id === 'photoFile') {
      loadPhoto(ev.target.files && ev.target.files[0]);
      ev.target.value = '';
      return;
    }
    if (ev.target.id === 'ingFile') {
      // 选完文件回到的是「挑完材料」那一页（原来的清单），不是识别结果页 —— 结果页的「重新导入」就靠这一条
      if (ev.target.files && ev.target.files.length) ingRealFiles(ev.target.files);
      ev.target.value = '';
      return;
    }
    if (ev.target.id === 'handoffFile') {
      const hf = ev.target.files && ev.target.files[0];
      if (hf) {
        const hr = new FileReader();
        hr.onload = () => {
          state.handoffIn = String(hr.result || '');
          state.handoffPreview = decodeHandoff(state.handoffIn);
          state.handoffMode = 'import';
          renderOverlay();
        };
        hr.onerror = () => toast('读不了这个文件');
        hr.readAsText(hf);
      }
      ev.target.value = '';
      return;
    }
    if (ev.target.id !== 'restoreFile') return;
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const text = String(r.result || '');
      const info = inspectBackup(text);
      state.toRestore = { text, info, name: f.name };
      if (state.overlay !== 'restoreOk' && state.overlay !== 'restoreErr') openOverlay(info.ok ? 'restoreOk' : 'restoreErr');
      else renderOverlay();
    };
    r.onerror = () => toast('读不了这个文件');
    r.readAsText(f);
    ev.target.value = '';
  });

  // 导入页的「把文件拖进来」必须真的能拖：只收文件，不接文本/链接；掉进页面任何位置都当导入
  const looksLikeFileDrag = (ev) => {
    const dt = ev.dataTransfer;
    if (!dt) return false;
    const types = dt.types ? Array.from(dt.types) : [];
    if (types.indexOf('Files') >= 0) return true;
    if (dt.items) {
      for (const it of Array.from(dt.items)) {
        if (it && it.kind === 'file') return true;
      }
    }
    return false;
  };

  document.addEventListener('dragover', (ev) => {
    if (state.overlay !== 'ingest' || !looksLikeFileDrag(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    const zone = $('.ingdrop');
    if (zone) zone.classList.add('over');
  });

  document.addEventListener('dragleave', (ev) => {
    const zone = $('.ingdrop');
    if (!zone) return;
    if (!ev.relatedTarget || !zone.contains(ev.relatedTarget)) zone.classList.remove('over');
  });

  document.addEventListener('drop', (ev) => {
    if (state.overlay !== 'ingest' || !looksLikeFileDrag(ev)) return;
    ev.preventDefault();
    const zone = $('.ingdrop');
    if (zone) zone.classList.remove('over');
    if (state.ingest.phase === 'rec') {
      toast('正在听写，等这一轮结束再换材料');
      return;
    }
    const files = ev.dataTransfer && ev.dataTransfer.files;
    if (!files || !files.length) {
      toast('没拿到文件，试一试「选文件」');
      return;
    }
    ingRealFiles(files);
  });

  function ovlRestoreOk() {
    const head = ovlHeadHtml('确认恢复', '先看一眼，再决定');
    const t = state.toRestore || {};
    const p = (t.info && t.info.preview) || {};
    const row = (k, v) => `<p class="body" style="display:flex;justify-content:space-between;gap:12px"><span>${k}</span><span style="color:var(--ink-2)">${v}</span></p>`;
    return {
      head,
      body: `
        <p class="micro mt-8">${esc(t.name || '备份文件')}</p>
        <h2 class="display" style="font-size:24px">这份备份里有</h2>
        <div class="card mt-12 tight-pad">
          ${row('待确认', (p.check || 0) + ' 件（已处理 ' + (p.pressed || 0) + '）')}
          ${row('记忆卡', (p.cards || 0) + ' 张')}
          ${row('勾过的待办', (p.todos || 0) + ' 件')}
          ${row('偏好', p.prefs ? '会一起带回来' : '文件里没有')}
          ${row('导出时间', p.at || '没写')}
        </div>
        <p class="note mt-12">按 id 合并：只改能对上的条目，文件里没有的保持原样 —— 不整库覆盖。</p>
        <div class="row gap-8 mt-16">
          <button class="btn primary" style="flex:1.4" data-act="restoreConfirm">确认恢复</button>
          <button class="btn ghost" style="flex:1" data-act="restoreCancel">取消</button>
        </div>`,
    };
  }

  function ovlTimetable() {
    const head = ovlHeadHtml('课程表', '多门课程 · 仅保存在本机');
    return { head, body: '<div id="timetableMount" aria-label="多课程课表管理"></div>' };
  }

  function ovlRestoreErr() {
    const head = ovlHeadHtml('恢复没成', '换个文件就行');
    const info = (state.toRestore && state.toRestore.info) || { why: '读不了这个文件', hint: '换一个试试', code: '?' };
    return {
      head,
      body: `
        <div class="card mt-8 tight-pad">
          <p class="body">${esc(info.why)}</p>
          <p class="micro mt-6">${esc(info.hint)}</p>
          <p class="micro mt-8" style="color:var(--ink-3)">码：${esc(info.code || '?')}</p>
        </div>
        <div class="row gap-8 mt-16">
          <button class="btn primary" style="flex:1.4" data-act="pickRestore">换一个文件</button>
          <button class="btn ghost" style="flex:1" data-act="restoreCancel">先不恢复</button>
        </div>`,
    };
  }

  function persistPrefs() {
    try {
      localStorage.setItem('shike.prefs', JSON.stringify(state.prefs));
    } catch (e) {
      /* 隐私模式下不让写，忽略：偏好只在本次会话有效 */
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem('shike.prefs');
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') state.prefs = Object.assign({}, state.prefs, p);
    } catch (e) {
      /* 坏值就当没有 */
    }
  }

  function download(name, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** 导出这一讲：Markdown 版时间轴（安卓端 Exporter 的同口径文本） */
  function exportAll() {
    const lines = [];
    lines.push('# ' + state.course.title + ' · ' + state.course.session);
    lines.push('');
    lines.push('> 停止位置：' + SK.mmss(state.scene.endMs) + '（p.' + state.scene.currentPage + ' 之后）');
    lines.push('');
    lines.push('## 时间轴');
    state.segments.forEach((s) => {
      const page = (state.anchors.filter((a) => a.tMs <= s.startMs).pop() || {}).page;
      lines.push('');
      lines.push('### ' + SK.mmss(s.startMs) + (page ? ' · p.' + page : ''));
      lines.push('');
      lines.push(s.conf >= SK.CONF_HIGH ? '' : '> 约：这一段置信 ' + SK.pct(s.conf) + '');
      lines.push(s.text);
    });
    lines.push('');
    lines.push('## 待确认');
    state.checklist.forEach((c) => {
      lines.push('- [' + (c.state === 'unknown' ? ' ' : c.state === 'pass' ? 'x' : '-') + '] ' + c.title);
    });
    const md = lines.join('\n');
    download('shike-' + state.course.title + '.md', md);
    state.exported = {
      name: 'shike-' + state.course.title + '.md',
      meta: (new TextEncoder().encode(md).length / 1024).toFixed(1) + ' KB · 含时间轴、待确认、复习卡',
    };
    render();
    toast('已导出 Markdown');
  }

  // ---------------------------------------------------------------- 二级页：搜索 / 课程库 / 报告 / 垃圾箱 / 设置

  function ovlHeadHtml(title, sub, right) {
    return `<button class="back" data-act="ovlClose" aria-label="返回">${icon('back')}</button>
      <span class="htxt"><p class="ttl" id="ovlTitle">${esc(title)}</p>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</span>
      ${right ? `<span class="hact">${right}</span>` : ''}`;
  }

  let lastFocus = null;
  function rememberFocus() {
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae !== document.documentElement) lastFocus = ae;
  }
  function restoreFocus() {
    const el = lastFocus;
    lastFocus = null;
    if (el && el.isConnected && typeof el.focus === 'function') el.focus();
  }
  /** 把 Tab 焦点圈在当前打开的对话框内，避免键盘用户跑到背景页。 */
  function trapFocus(e) {
    if (e.key !== 'Tab') return;
    const root = $('#ovl.on') || $('#sheetMask.on');
    if (!root) return;
    const list = $$('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  }

  function openOverlay(kind) {
    if (!kind) return;
    if (state.overlay === 'ingest' && kind !== 'ingest' && (ingestRunBusy || ingestReadHandles.size)) cancelIngRun();
    const wasOpen = !!state.overlay;
    if (!wasOpen) rememberFocus();
    state.overlay = kind;
    if (kind === 'search') {
      state.q = '';
      state.qKind = 'all';
      state.qFocus = true;
    }
    if (kind === 'ask') state.ask = { q: '', log: [], busy: false };
    if (kind !== 'library') state.openLecture = null;
    renderOverlay();
    if (!wasOpen && kind !== 'search') {
      const first = $('#ovl .back') || $('#ovl');
      if (first) setTimeout(() => first.focus(), 0);
    }
  }

  function closeOverlay() {
    if (state.overlay === 'ingest' && (ingestRunBusy || ingestReadHandles.size)) cancelIngRun();
    state.overlay = null;
    state.qFocus = false;
    renderOverlay();
    restoreFocus();
  }

  function renderOverlay() {
    const ovl = $('#ovl');
    if (!ovl) return;
    if (!state.overlay) {
      ovl.classList.remove('on');
      ovl.setAttribute('aria-hidden', 'true');
      const ph0 = $('.phone');
      if (ph0) ph0.dataset.ovl = '';
      return;
    }
    const views = {
      search: ovlSearch,
      library: ovlLibrary,
      reports: ovlReports,
      trash: ovlTrash,
      ask: ovlAsk,
      settings: ovlSettings,
      how: ovlHow,
      ingest: ovlIngest,
      guide: ovlGuide,
      handoff: ovlHandoff,
      restoreOk: ovlRestoreOk,
      restoreErr: ovlRestoreErr,
      timetable: ovlTimetable,
      timeline: ovlTimeline,
      explain: ovlExplain,
    };
    const v = views[state.overlay]();
    $('#ovlHead').innerHTML = v.head;
    $('#ovlBody').innerHTML = v.body;
     if (state.overlay === 'timetable') {
       const mount = $('#timetableMount');
       if (mount && window.ShikeTimetable && typeof window.ShikeTimetable.mount === 'function') {
         window.ShikeTimetable.mount(mount, { onOpen: openCourseKnowledge, now: () => state.nowMs });
       } else if (mount) {
         mount.innerHTML = '<p class="body">课表模块还没加载，请刷新页面再试。</p>';
       }
     }
    // 底栏高度是布局里量出来的，别写死 74px：写死了二级页底下会漏出半行「今天」
    const bar = $('.tabbar');
    if (bar) ovl.style.bottom = bar.offsetHeight + 'px';
    const ph = $('.phone');
    if (ph) ph.dataset.ovl = '1';
    if (bar && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        ovl.style.bottom = bar.offsetHeight + 'px';
      });
    }
    ovl.classList.add('on');
    ovl.setAttribute('aria-hidden', 'false');
    const inp = $('#qInput');
    if (inp && state.qFocus) {
      inp.focus();
      const n = inp.value.length;
      try {
        inp.setSelectionRange(n, n);
      } catch (e) {
        /* 输入框还没挂上光标，忽略 */
      }
      state.qFocus = false;
    }
  }

  /** 搜索索引：不进内核，只把界面已有的东西摊平 —— 阈值和时刻仍由内核格式化 */
  // id 是出处指回用的：seg:2 / todo:1 / q:0 / card:3 / cal:5 / lec:1
  function searchIndex() {
    const out = [];
    state.segments.forEach((s, i) => {
      const a = state.anchors.filter((x) => x.tMs <= s.startMs).pop();
      out.push({
        id: 'seg:' + i,
        kind: '转写',
        text: s.text,
        meta: SK.mmss(s.startMs) + '–' + SK.mmss(s.endMs) + (a && a.page ? ' · 板书 第 ' + a.page + ' 页' : '') + ' · 置信 ' + SK.pct(s.conf),
        go: 'timeline',
      });
    });
    state.todos.forEach((td, i) => out.push({ id: 'todo:' + i, kind: '待办', text: td.text, meta: td.meta, go: 'today' }));
    state.questions.forEach((q, i) => out.push({ id: 'q:' + i, kind: '疑问', text: q, meta: '复习页 · 课上没听懂', go: 'review' }));
    state.cards.forEach((c, i) =>
      out.push({ id: 'card:' + i, kind: '记忆卡', text: c.q, meta: '第 ' + c.box + ' 盒 · ' + SK.until(c.dueMs, state.nowMs), go: 'review' }),
    );
    state.checklist.forEach((c, i) =>
      out.push({
        id: 'cal:' + i,
        kind: '待确认',
        text: c.title,
        meta: c.state === 'unknown' ? '还没处理' : c.state === 'pass' ? '已采纳' : c.state === 'fail' ? '已删掉（在垃圾箱）' : '已改到别处',
        go: 'check',
      }),
    );
    (state.ingest.texts || []).forEach((t, i) =>
      out.push({
        id: 'ing:' + i,
        kind: t.kind === '录音转写' ? '录音转写' : t.kind === '课件文字' ? '课件文字' : '照片文字',
        text: t.text,
        meta: t.name + ' · ' + (t.engine || '本机识别') + ' · 机器识的，可能有错',
        go: 'ingest',
      }),
    );
    state.lectures.forEach((l, i) => {
      out.push({
        id: 'lec:' + i,
        kind: '讲次',
        text: '第 ' + l.n + ' 讲 · ' + l.title,
        meta: l.date + ' · ' + (l.state === 'live' ? '本讲' : l.state === 'new' ? '待上' : '往讲'),
        go: 'library',
        lec: l.id,
      });
      (l.digest || []).forEach((text, j) => {
        out.push({
          id: 'dig:' + l.id + ':' + j,
          kind: '往讲',
          text,
          meta: '第 ' + l.n + ' 讲 · ' + l.title + ' · ' + l.date + ' · 可搜索摘要',
          go: 'library',
          lec: l.id,
        });
      });
    });
    return out;
  }

  /** 相关度：正文里出现几次算几分，元信息命中算半分，条目类型再乘个权重 */
  function searchScore(h, q) {
    if (!q) return 0;
    const text = h.text.toLowerCase();
    let n = 0;
    let at = -1;
    while ((at = text.indexOf(q, at + 1)) >= 0) n += 1;
    if (h.meta.toLowerCase().indexOf(q) >= 0) n += 0.5;
    const w = { 转写: 1, 待确认: 1.2, 记忆卡: 1.1, 待办: 0.9, 疑问: 0.9, 讲次: 0.6, 往讲: 1.05, 照片文字: 1.1, 录音转写: 1.1, 课件文字: 1.1 }[h.kind] || 1;
    return n * w;
  }

  /** 高亮：先转义再加 <mark>，关键词里的 < > 也不会变成标签 */
  function markHi(html, q) {
    const key = esc(String(q || '').trim());
    if (!key) return html;
    return html.split(key).join(`<mark data-hl="1">${key}</mark>`);
  }

  function hitHtml(h, q) {
    return `<button class="hit" data-act="hit" data-go="${h.go}"${h.lec ? ` data-lec="${h.lec}"` : ''}>
      <span class="chip plain">${esc(h.kind)}</span>
      <span class="body" style="font-size:14.5px">${markHi(esc(h.text), q)}</span>
      <span class="micro">${markHi(esc(h.meta), q)}</span>
    </button>`;
  }

  /** 空搜索时的「按什么看」：每个类型给个入口，讲次按日期排 */
  function searchBrowseHtml() {
    const all = searchIndex();
    const kinds = ['转写', '待办', '疑问', '记忆卡', '待确认', '讲次', '往讲'];
    const chips = kinds
      .map((k) => {
        const n = all.filter((h) => h.kind === k).length;
        return `<button class="chip plain" data-act="qKind" data-k="${k}">${k} ${n}</button>`;
      })
      .join('');
    const recent = state.lectures
      .slice(0, 3)
      .map((l) => `<button class="listrow" data-act="lecToggle" data-id="${esc(l.id)}"><span class="body">第 ${l.n} 讲 · ${esc(l.title)}</span><span class="micro">${esc(l.date)}</span></button>`)
      .join('');
    return `<p class="micro mt-12">按类型看</p>
      <div class="row wrap gap-6 mt-6" data-browse="1">${chips}</div>
      <p class="micro mt-16">按日期看讲次</p>
      <div class="card mt-6 tight-pad">${recent}</div>`;
  }

  function searchResultsHtml() {
    const q = state.q.trim().toLowerCase();
    const all = searchIndex().filter((h) => state.qKind === 'all' || h.kind === state.qKind);
    if (!q) {
      return `<p class="empty">输入关键词。全课程能搜到 ${all.length} 条：本讲正文（转写、待办、疑问、记忆卡、待确认）与往讲摘要。</p>` +
        `<p class="micro">最近 6 条</p>` +
        all.slice(0, 6).map((h) => hitHtml(h, '')).join('') +
        searchBrowseHtml();
    }
    const items = all
      .map((h) => ({ h, s: searchScore(h, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.h.text.length - b.h.text.length)
      .map((x) => x.h);
    if (!items.length) {
      return `<p class="empty">没找到「${esc(state.q)}」<br>换个词试试；本讲正文和往讲摘要都已搜过</p>` + searchBrowseHtml();
    }
    return `<p class="micro mt-12">${items.length} 条 · 按相关度 · 点一条跳过去</p>` +
      items.slice(0, 40).map((h) => hitHtml(h, q)).join('');
  }

  function ovlSearch() {
    const kinds = ['all', '转写', '待办', '疑问', '记忆卡', '待确认', '讲次', '往讲'];
    const head = ovlHeadHtml('搜索', '本讲正文 + 往讲摘要');
    const body = `
      <div class="searchbox">
        ${icon('search')}
        <input id="qInput" type="search" enterkeyhint="search" placeholder="例：罗尔 / 链式法则 / p.9 / 待办" value="${esc(state.q)}" aria-label="搜索本讲与往讲摘要">
      </div>
      <div class="seg mt-12">${kinds
        .map((k) => `<button data-act="qKind" data-k="${k}" class="${state.qKind === k ? 'on' : ''}">${k === 'all' ? '全部' : k}</button>`)
        .join('')}</div>
      <div id="qResults" class="mt-8">${searchResultsHtml()}</div>
      <p class="footnote mt-16">本讲搜标题与正文；往讲搜可搜索摘要（完整正文仍在原设备）。命中文字会高亮。</p>`;
    return { head, body };
  }

  function ovlLibrary() {
    const live = state.lectures.filter((l) => l.state === 'live').length;
    const head = ovlHeadHtml('课程库', `${state.course.title} · 共 ${state.lectures.length} 讲 · ${live} 讲在录`);
    const rows = state.lectures
      .map((l) => {
        const open = state.openLecture === l.id;
        const st = l.state === 'live' ? 'blue' : 'plain';
        const label = l.state === 'live' ? '本讲' : l.state === 'new' ? '待上' : '往讲';
        const sum = open
          ? `<div class="lecsum">
              <span class="stack gap-4"><span class="k">${l.state === 'live' ? SK.pct(l.done) : l.state === 'new' ? '—' : '100%'}</span><span class="v">覆盖</span></span>
              <span class="stack gap-4"><span class="k">${l.cards}</span><span class="v">记忆卡</span></span>
              <span class="stack gap-4"><span class="k">${l.checked}</span><span class="v">待确认</span></span>
            </div>`
          : '';
        const dig = open && Array.isArray(l.digest) && l.digest.length
          ? `<div class="lecdigest">
              <span class="micro">可搜索的往讲摘要（完整正文在原设备）</span>
              ${l.digest.map((t) => `<span class="body" style="font-size:14px">${esc(t)}</span>`).join('')}
            </div>`
          : '';
        return `<button class="lecrow${l.state === 'live' ? ' live' : ''}" data-act="lecToggle" data-id="${l.id}" aria-expanded="${open}">
            <span class="lecnum">${l.n}</span>
            <span class="grow stack gap-4"><span class="title" style="font-size:15px">${esc(l.title)}</span><span class="micro">${esc(l.date)} · ${l.state === 'live' ? '正在听' : l.state === 'new' ? '还没开始' : '已归档'}</span></span>
            <span class="chip ${st}"><b class="dot"></b>${label}</span>
            <span class="chev">${icon('chev')}</span>
          </button>${sum}${dig}`;
      })
      .join('');
    const body = `
      <div class="card mt-8 tight-pad">${rows}</div>
      <p class="eyebrow mt-20">新建一讲</p>
      <div class="row gap-8 mt-8">
        <input class="field" id="lecTitle" placeholder="例：第 8 讲 · 泰勒公式" style="flex:1" aria-label="新讲标题">
        <button class="btn primary" style="height:44px" data-act="libAdd">加进课表</button>
      </div>
      <p class="footnote mt-12">往讲只留摘要：它的时间轴与录音在另一台设备上；接力包不会把录音搬过来。</p>`;
    return { head, body };
  }

  function ovlReports() {
    const segTotal = state.segments.reduce((a, s) => a + (s.endMs - s.startMs), 0);
    const hiMs = state.segments.filter((s) => s.conf >= SK.CONF_HIGH).reduce((a, s) => a + (s.endMs - s.startMs), 0);
    const listen = segTotal ? hiMs / segTotal : 0;
    const avg = segTotal ? state.segments.reduce((a, s) => a + s.conf * (s.endMs - s.startMs), 0) / segTotal : 0;
    const covered = state.scene.covered || new Set(state.anchors.map((a) => a.page)).size;
    const cover = covered / state.scene.pageCount;
    const t = tally();
    const done = t.pass + t.fail + t.skip;
    const pack = SK.packHandoff(state, state.nowMs);
    const rows = [
      ['听清率', SK.pct(listen), '按时长加权：置信 ≥ 80% 的段占了多久'],
      ['平均置信', SK.pct(avg, 2), '段置信按时长加权，不是简单平均'],
      ['覆盖页数', covered + ' / ' + state.scene.pageCount, SK.pct(cover) + (cover < SK.PAGE_COVERAGE_MIN ? ' · 低于 60%，已进待确认' : ' · 够用')],
      ['转写段', state.segments.length + ' 段', '共 ' + SK.mmss(state.scene.durationMs) + ' · 停在 ' + SK.mmss(state.scene.endMs)],
      ['待确认', done + ' / ' + t.total, t.unknown ? '还剩 ' + t.unknown + ' 件' : '全清'],
      ['接力包', pack.sizeKb.toFixed(1) + ' KB', '不含录音与照片'],
      ['同步（演示占位）', state.pendingOps + ' 条待发', state.networkTiers[state.network].label + ' · 不连接真实同步服务，数字只用于演示队列'],
    ]
      .map((r) => `<div class="rrow"><span class="stack gap-2"><span class="k">${r[0]}</span><span class="note">${esc(r[2])}</span></span><span class="v">${esc(r[1])}</span></div>`)
      .join('');
    const boxes = [1, 2, 3, 4, 5]
      .map((b) => {
        const n = state.cards.filter((c) => c.box === b).length;
        return `<div class="brow"><span class="k">第 ${b} 盒</span>${meter(n / Math.max(1, state.cards.length), 'blue')}<span class="v">${n} 张</span></div>`;
      })
      .join('');
    const head = ovlHeadHtml('这一讲的报告', state.course.session + ' · 全课 ' + SK.mmss(state.scene.durationMs), `<button class="btn ghost-sm" data-act="export">${icon('download')}导出</button>`);
    const body = `<div class="card mt-8 tight-pad">${rows}</div>
      <p class="eyebrow mt-20">五盒分布</p>
      <div class="card mt-8 tight-pad">${boxes}</div>
      <p class="footnote mt-16">口径与安卓端同一份（core.js）：80% / 55% / 60% / 五盒 1·2·4·7·15 天。</p>`;
    return { head, body };
  }

  function ovlTrash() {
    const items = state.trash;
    const head = ovlHeadHtml('垃圾箱', items.length ? items.length + ' 条 · 可恢复，也可清空' : '空的', items.length ? `<button class="btn ghost-sm" data-act="trashPurge">${icon('trash')}清空</button>` : '');
    if (!items.length) {
      return {
        head,
        body: `<div class="card dashed mt-20"><p class="body">还没有删掉的东西。</p><p class="micro mt-4">在「待确认」里点「删掉」的条目会先来这里；30 天内都能恢复。</p></div>`,
      };
    }
    const rows = items
      .map(
        (it) => `<div class="prow">
          <span class="tile-icon">${icon('trash')}</span>
          <span class="grow stack gap-4"><span class="body" style="font-size:14.5px">${esc(it.title)}</span><span class="micro">${esc(it.kind || '待确认')} · ${esc(it.at || '刚刚')}</span></span>
          <button class="btn ghost-sm" data-act="restore" data-id="${it.id}">${icon('undo')}恢复</button>
        </div>`,
      )
      .join('');
    return {
      head,
      body: `<div class="card mt-8 tight-pad">${rows}</div>
        <p class="footnote mt-16">恢复 = 回到待确认清单（状态回「未处理」）；清空 = 连条目一起删掉，不能再撤。</p>`,
    };
  }

  /** 问这一讲：只在这一讲的材料里检索，检不到就说检不到 —— 不做「听起来很像」的答案 */
  // 三字窗更挑：两字窗会把「为什么」这种虚词当成命中，问「δ–ε 为什么」能配上一张讲柯西条件的卡
  const ASK_STOP = ['为什么', '是什么', '怎么样', '怎么来', '这一讲', '这一页', '这个', '那个', '什么', '怎么'];
  function askGrams(s) {
    const t = String(s).replace(/[\s，。、？！「」『』（）()：:；;—–~-]/g, '');
    const out = [];
    for (let i = 0; i < t.length - 2; i++) {
      const g = t.slice(i, i + 3);
      if (ASK_STOP.indexOf(g) < 0) out.push(g);
    }
    return out;
  }

  function askReply(q) {
    const g = askGrams(q);
    if (g.length < 2) return { ok: false, why: '问得再具体一点：某一页、某个符号、或者哪一件待确认。' };
    const docs = searchIndex();
    const scored = docs
      .map((d) => {
        let n = 0;
        g.forEach((x) => {
          if (d.text.indexOf(x) >= 0) n++;
        });
        return { d, n };
      })
      .sort((a, b) => b.n - a.n);
    const top = scored[0];
    const need = Math.max(2, Math.ceil(g.length / 3));
    if (!top || top.n < need) {
      return {
        ok: false,
        why: '这一讲的转写、待确认、记忆卡里都没有提到。拾课不替你猜 —— 你可以把它记成一条新疑问，或者下课直接问老师。',
        near: scored
          .filter((x) => x.n > 0)
          .slice(0, 2)
          .map((x) => x.d.text),
      };
    }
    return {
      ok: true,
      kind: top.d.kind,
      meta: top.d.meta,
      text: top.d.text,
      go: top.d.go,
      weak: scored[1] && scored[1].n === top.n,
      others: scored
        .filter((x) => x !== top && x.n > 0)
        .slice(0, 2)
        .map((x) => x.d.text),
    };
  }

  /** 追问：把「下一句能问什么」摆出来，问出去仍然是完整一句话 */
  function askFollowups(a) {
    const out = [];
    const push = (q) => {
      const t = String(q || '').trim();
      if (t && out.indexOf(t) < 0 && t.length >= 6) out.push(t);
    };
    if (a && a.ok) {
      const cite = (a.cites && a.cites[0]) || null;
      if (cite && cite.quote) push('「' + String(cite.quote).slice(0, 12) + '」是在说什么？');
      if (cite && cite.meta) push(cite.meta.replace(/^board\s*/, '第 ') + ' 那里还讲了什么？');
      if (a.meta && a.text) push(String(a.text).slice(0, 14) + ' 和这一讲有什么关系？');
    }
    state.checklist
      .filter((c) => c.state === 'unknown')
      .slice(0, 2)
      .forEach((c) => push(c.title));
    return out.slice(0, 3);
  }

  function askFollowHtml(a) {
    const list = askFollowups(a);
    if (!list.length) return '';
    const chips = list
      .map((q) => `<button class="chip plain" data-act="askSeed" data-q="${esc(q)}">${esc(q)}</button>`)
      .join('');
    return `<div class="mt-8" data-follow="1"><p class="micro">接着问</p><div class="row wrap gap-6 mt-6">${chips}</div></div>`;
  }

  function askAnsHtml(a) {
    if (a && a.pending) {
      return `<div class="card ans-card tight-pad" data-src="pending" data-pending="1">
        <div class="think"><i></i><i></i><i></i><span class="micro">在翻这一讲的材料</span></div>
      </div>`;
    }
    if (a && a.src === 'remote') return qaAnsHtml(a);
    return localAnsHtml(a);
  }

  /** 组织好的回答：正文 + 逐条出处（每条都能点回原处） */
  function qaAnsHtml(a) {
    const cites = (a.cites || [])
      .map(
        (c) => `<div class="cite-row">
        <div class="row gap-6 align-center"><span class="chip plain">${esc(c.kind)}</span><span class="micro">${esc(c.meta)}</span></div>
        <p class="body mt-4 quote">“${esc(c.quote)}”</p>
        <button class="btn quiet-sm mt-6" data-act="hit" data-go="${esc(c.go)}">去原处看 ${icon('chev')}</button>
      </div>`,
      )
      .join('');
    const dropNote = a.dropped ? `<p class="micro mt-8">有 ${a.dropped} 处引文与原文对不上，已略去。</p>` : '';
    const ins = a.insufficient ? '<p class="micro mt-8" style="color:var(--ink-2)">材料不足以回答，没有往下猜。</p>' : '';
    const foot = `<p class="footnote mt-10">出处 ${(a.cites || []).length} 条 · 逐条对照原文</p>`;
    return `<div class="card ans-card tight-pad" data-src="remote" data-cites="${(a.cites || []).length}" data-drop="${a.dropped || 0}">
      <p class="body">${esc(a.answer)}</p>
      ${cites ? '<p class="micro mt-12">出处</p>' + cites : ''}
      ${dropNote}${ins}
      ${foot}
    </div>`;
  }

  function localAnsHtml(a) {
    if (!a.ok) {
      const near = (a.near || [])
        .map((n) => `<button class="chip plain" data-act="askSeed" data-q="${esc(n)}">${esc(n.slice(0, 18))}…</button>`)
        .join('');
      return `<div class="card ans-card tight-pad" data-src="local">
        <p class="body" style="color:var(--ink-2)">${esc(a.why)}</p>
        ${near ? `<p class="micro mt-10">也许你想问</p><div class="row wrap gap-6 mt-6">${near}</div>` : ''}
      </div>`;
    }
    const others = (a.others || [])
      .map((n) => `<button class="chip plain" data-act="askSeed" data-q="${esc(n)}">${esc(n.slice(0, 18))}…</button>`)
      .join('');
    return `<div class="card ans-card tight-pad" data-src="local">
      <div class="row gap-6 align-center"><span class="chip blue">${esc(a.kind)}</span><span class="micro">${esc(a.meta)}</span></div>
      <p class="body mt-8">${esc(a.text)}</p>
      <button class="btn quiet-sm mt-10" data-act="hit" data-go="${a.go}">去原处看 ${icon('chev')}</button>
      ${a.weak ? '<p class="micro mt-8">这条不是唯一命中的，另外几处也很接近，别当成定论。</p>' : ''}
      ${others ? `<p class="micro mt-10">也提到了</p><div class="row wrap gap-6 mt-6">${others}</div>` : ''}
    </div>`;
  }

  /* ── 问这一讲：组织答案 / 出处校验 / 静默降级 ─────────────── */

  // 凭据只在 tools/qa_service.mjs 那一侧，浏览器拿不到；页面也不显示它的任何形态。
  const QA = {
    base: location.protocol === 'file:' ? String(window.SHIKE_LOCAL_ORIGIN || 'http://127.0.0.1:8791').replace(/\/+$/, '') : '',
    timeoutMs: 14000,
    // 地址后加 ?nolive=1 可固定成「只用本地材料」的演示态
    offline: /[?&]nolive=1/.test(location.search),
  };

  // 万一上游把凭据回显进正文，渲染前再抹一遍（服务端已抹一次，这里兜底）
  function qaRedact(s) {
    return String(s || '').replace(/sk-[A-Za-z0-9_\-]{6,}/g, '[redacted]');
  }

  function qaNorm(s) {
    return String(s || '')
      .replace(/\s+/g, '')
      .replace(/[，。、；：！？,.;:!?"'「」『』（）()《》【】\-—–~…]/g, '');
  }

  /** 前端二次校验：引文必须真的出现在它自称的那条材料里 */
  function qaQuoteOk(text, quote) {
    const q = qaNorm(quote);
    if (q.length < 6 || q.length > 60) return false;
    return qaNorm(text).indexOf(q) >= 0;
  }

  function qaProbe() {
    if (QA.offline) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    fetch(QA.base + '/api/health', { signal: ctl.signal })
      .then((r) => r.json())
      .then((j) => {
        state.qa.status = j && j.ok !== false && j.name === 'shike' && j.ready ? 'ready' : 'down';
      })
      .catch(() => {
        state.qa.status = 'down';
      })
      .finally(() => {
        clearTimeout(timer);
        if (state.overlay === 'ask') renderOverlay();
      });
  }

  /** 挑给服务看的材料：三字窗命中多的优先，最多 6 条 */
  function qaDocsFor(q) {
    const g = askGrams(q);
    const all = searchIndex();
    if (!g.length) return { docs: all.slice(0, 4), g };
    const scored = all
      .map((d) => ({ d, n: g.filter((x) => d.text.indexOf(x) >= 0).length }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 6)
      .map((x) => x.d);
    // 命中的不足 3 条时，补几条别的材料：得看到「这一讲还有什么」才敢说没有
    const picked = scored.length ? scored : all.slice(0, 3);
    if (picked.length < 3) {
      for (const d of all) {
        if (picked.length >= 3) break;
        if (picked.indexOf(d) < 0) picked.push(d);
      }
    }
    return { docs: picked, g };
  }

  async function qaAsk(q, docs) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), QA.timeoutMs);
    let j;
    try {
      const r = await fetch(QA.base + '/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q, docs }),
        signal: ctl.signal,
      });
      j = await r.json();
      if (!r.ok || !j || !j.ok) throw new Error((j && j.message) || 'HTTP ' + r.status);
    } finally {
      clearTimeout(timer);
    }
    const byId = new Map(docs.map((d) => [d.id, d]));
    const all = Array.isArray(j.citations) ? j.citations : [];
    const kept = all.filter((c) => {
      const d = byId.get(String(c.id));
      return d && qaQuoteOk(d.text, c.quote);
    });
    state.qa.status = 'ready';
    return {
      ok: true,
      src: 'remote',
      answer: qaRedact(j.answer),
      cites: kept.map((c) => {
        const d = byId.get(String(c.id));
        return { id: d.id, kind: d.kind, meta: d.meta, go: d.go, quote: String(c.quote) };
      }),
      dropped: Math.max(all.length - kept.length, Number(j.dropped) || 0),
      insufficient: !!j.insufficient,
    };
  }

  /** 先试服务，连不上就用本地材料（同一份材料、同样的三字窗口径），界面无差别 */
  async function askResolve(q) {
    const { docs, g } = qaDocsFor(q);
    if (g.length < 2) {
      return { ok: false, why: '问得再具体一点：某一页、某个符号、或者哪一件待确认。', src: 'local' };
    }
    if (!QA.offline) {
      try {
        return await qaAsk(q, docs);
      } catch (e) {
        state.qa.status = 'down';
        state.qa.note = String((e && e.message) || '没连上');
      }
    }
    return { ...askReply(q), src: 'local' };
  }

  function askScrollBottom() {
    const b = $('#ovlBody');
    if (b) b.scrollTop = b.scrollHeight;
  }

  async function askGo(q) {
    if (!q) return;
    const log = state.ask.log;
    log.push({ q, a: { pending: true } });
    state.ask.q = '';
    state.ask.busy = true;
    renderOverlay();
    askScrollBottom();
    let a;
    try {
      a = await askResolve(q);
    } catch (e) {
      a = { ok: false, why: '出了点问题：' + String((e && e.message) || e), src: 'local' };
    }
    if (state.ask.log !== log) return; // 期间清空过
    const entry = log[log.length - 1];
    if (entry && entry.a && entry.a.pending) entry.a = a;
    state.ask.busy = false;
    renderOverlay();
    askScrollBottom();
  }

  function ovlHow() {
    const list = (window.SHIKE_HOW && window.SHIKE_HOW[state.tab]) || [];
    const rows = list
      .map((s) => `<p class="body" style="padding:11px 0;border-bottom:1px solid var(--line-soft)">${esc(s)}</p>`)
      .join('');
    return {
      head: ovlHeadHtml('怎么看这些', '这一屏只回答一个问题'),
      body: `<div class="card tight-pad">${rows}</div>
        <p class="footnote mt-12">看不清的地方，随时可以点右上角问「问这一讲」。</p>`,
    };
  }

  // ---------------------------------------------------------------- 首次引导（评审 ②）

  const GUIDE = [
    {
      t: '先看「今天」',
      b: '一屏只回答一个问题。今天只说一件事：接着 p.13 往下看；做完打个勾，页面就往下走。',
      tip: '右下角圆钮：上课时随手记一句 / 拍板书 / 丢问号。',
    },
    {
      t: '「课表」是你的课程',
      b: '导入课程表后，一眼看到今天有什么课；点其中一门课，就跳到这门课的知识点。',
      tip: '课程表导入入口就在课表这一屏最上面。',
    },
    {
      t: '「知识点」点一下就说明',
      b: '导入的图片、语音、PPT 会按出处整理到这里。点任意一条，AI 用这份材料说明它是什么。',
      tip: '说明只拿这份材料回答，每句都指回原文。',
    },
    {
      t: '「复习」与「带走」',
      b: '复习只做今天到期的卡；换设备带走 96% 的材料（笔记、照片、问题，不带录音）。',
      tip: '数字怎么算的，在每屏右上角的「怎么看这些」里。',
    },
  ];

  function ovlGuide() {
    const i = Math.min(state.guideStep || 0, GUIDE.length - 1);
    const g = GUIDE[i];
    const dots = GUIDE.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    const head = ovlHeadHtml('第一次用', `${i + 1} / ${GUIDE.length} 步 · 30 秒看完`, '<button class="btn ghost-sm" data-act="guideSkip">跳过</button>');
    const body = `
      <div class="card mt-8">
        <p class="eyebrow">第 ${i + 1} 步</p>
        <h2 class="title mt-6" style="font-size:22px">${esc(g.t)}</h2>
        <p class="body mt-8">${esc(g.b)}</p>
        <p class="micro mt-10">${esc(g.tip)}</p>
      </div>
      <div class="guide-dots mt-16">${dots}</div>
      <div class="row gap-8 mt-16">
        <button class="btn ghost" style="flex:1" data-act="guideBack" ${i ? '' : 'disabled'}>上一步</button>
        <button class="btn primary" style="flex:1.4" data-act="guideNext">${i + 1 < GUIDE.length ? '下一步' : '开始用'}</button>
      </div>
      <p class="footnote mt-16">随时在「我的 → 第一次用？看 30 秒引导」里重看。</p>`;
    return { head, body };
  }

  function guideStart() {
    state.guideStep = 0;
    openOverlay('guide');
  }

  function guideNext() {
    if ((state.guideStep || 0) + 1 >= GUIDE.length) {
      state.seenGuide = true;
      closeOverlay();
      toast('开始用：今天只有一件事，做完打个勾');
      saveSoon();
      return;
    }
    state.guideStep = (state.guideStep || 0) + 1;
    renderOverlay();
  }

  function guideBack() {
    state.guideStep = Math.max(0, (state.guideStep || 0) - 1);
    renderOverlay();
  }

  function guideSkip() {
    state.seenGuide = true;
    closeOverlay();
    saveSoon();
  }

  // ---------------------------------------------------------------- AI 导入：边录边划重点 + 自动排计划

  const ING_STEPS = [
    { t: '看材料', d: '认出 10 页板书、42 分钟录音、2 份课件' },
    { t: '找重点', d: '讲到两次以上的、被圈住的、老师加重语气的那几句' },
    { t: '排计划', d: '把重点排进今天与复习，不用你动手' },
  ];

  /** 真实文件的三步：本机识别、按出处列出，不猜内容也不上传 */
  const ING_STEPS_REAL = [
    { t: '看材料', d: '数一数各是什么：照片、录音、课件' },
    { t: '本机识别', d: '照片认字、录音听写、.pptx / .docx 读正文；读不了的会明说' },
    { t: '记下来', d: '按照片行号、录音句子列出处，不改写、不编重点' },
  ];

  /** 演示材料：这一讲已经录下的照片、录音与课件。整理结果固定，便于核对 */
  const ING_POINTS = [
    { src: '语音', at: '0:00', text: '罗尔到拉格朗日：只换「端点值相等」这一条' },
    { src: '语音', at: '10:00', text: '三个条件逐条解释：缺连续性，连最值都保证不了' },
    { src: '语音', at: '20:00', text: '「ξ 只落在开区间」这半句没听清 —— 靠板书补' },
    { src: '语音', at: '30:00', text: '例题 1 构造辅助函数；例题 2 用柯西的参数曲线' },
    { src: '语音', at: '44:00', text: '课间铃之后没有新内容，这段跳过' },
    { src: '照片', at: 'p.3', text: '三个条件的结构图，圈了「开区间」' },
    { src: '照片', at: 'p.6', text: '拉格朗日的几何意义：割线斜率等于切线斜率' },
    { src: '照片', at: 'p.9', text: '例题 1 的辅助函数怎么构造出来的' },
    { src: '照片', at: 'p.11', text: '柯西定理的对应表：两个端点多写成一个参数' },
    { src: '照片', at: 'p.12', text: '你停下的那一页，右下角有老师的标记' },
    { src: '照片', at: 'p.16', text: '「ξ 在开区间」那句话的完整写法' },
    { src: 'PPT', at: '第 4 页', text: '中值定理三兄弟对照表' },
    { src: 'PPT', at: '第 7 页', text: '证明思路，一页纸讲完' },
    { src: 'PPT', at: '第 13 页', text: '两道例题的参考答案，只给关键步' },
  ];

  /** 排好的计划：时间 + 一句该做什么 + 点进去的那一屏 */
  const ING_PLAN = [
    { at: '现在', text: '接着 p.13 往下看（约 12 分钟）', to: 'timeline' },
    { at: '20:30', text: '复习今天到期的 2 张卡', to: 'review' },
    { at: '明早 8:00', text: '补拍 p.9，再回听 20:00 那半句', to: 'check' },
  ];

  const ING_SRC = { all: '三种一起', photo: '只有图片', ppt: '只有 PPT', voice: '只有语音' };

  function ingIdleHtml() {
    const src = state.ingest.src;
    const seg = Object.keys(ING_SRC)
      .map((k) => `<button data-act="ingSrc" data-k="${k}" class="${src === k ? 'on' : ''}">${ING_SRC[k]}</button>`)
      .join('');
    return `
      <div class="seg mt-8">${seg}</div>
      <div class="ingdrop mt-12">
        <span class="tile-icon blue">${icon('plus')}</span>
        <p class="body mt-10">把板书照片、课件或录音拖进来</p>
        <p class="micro mt-4">用自己的材料：手机相册、录音、PPT 都行；不联网、不上传。</p>
        <div class="row gap-8 mt-12">
          <button class="btn primary" style="flex:1.4" data-act="ingPick">选文件</button>
          <button class="btn ghost" style="flex:1" data-act="ingStart">用演示材料</button>
        </div>
        <p class="micro mt-8">演示材料 = 这一讲已经录好的那份（10 页照片 · 42 分钟录音 · 2 份课件），结果固定，方便对照。</p>
      </div>
      <p class="eyebrow mt-20">能拿到什么</p>
      <div class="card mt-8 tight-pad">
        <p class="body">真实文件：照片本机认字、录音本机听写、.pptx / .docx 直接读正文；旧版 .ppt、PDF、浏览器解不了的录音（如 AMR）读不了，会明说原因，不编重点。</p>
        <p class="micro mt-4">演示材料：14 处重点 + 今天与复习的计划，每处都标了「演示」。</p>
      </div>
      <p class="footnote mt-16">材料一直在这台手机上；只有你按「收下」，结果才写进这一讲。</p>`;
  }

  function ingScanHtml() {
    const step = state.ingest.step;
    const steps = state.ingest.demo ? ING_STEPS : ING_STEPS_REAL;
    const rows = steps.map((s, i) => {
      const done = i < step;
      const on = i === step && step < steps.length;
      return `<div class="ing-step ${done ? 'done' : ''} ${on ? 'on' : ''}">
        <span class="ing-dot">${done ? icon('check-sm') : on ? '<i class="blip"></i>' : ''}</span>
        <span class="grow stack gap-2" style="align-items:flex-start"><span class="body">${s.t}</span><span class="micro">${s.d}</span></span>
        <span class="micro">${done ? '好了' : on ? '在做' : '等着'}</span>
      </div>`;
    }).join('');
    return `
      <div class="card mt-8 tight-pad">
        <div class="row between">
          <p class="eyebrow">正在整理 · ${state.ingest.demo ? '演示材料' : '本地规则'}</p>
          <span class="pill">${icon('timer')}<b>${step >= steps.length ? '完成' : state.ingest.demo ? '约 33 秒' : '几秒'}</b></span>
        </div>
        ${rows}
        <div class="ing-bar mt-12"><i style="width:${Math.round((step / steps.length) * 100)}%"></i></div>
      </div>
      <p class="footnote mt-16">不用守着这一页：整理完会出现在「今天」顶部。</p>`;
  }

  function ingDoneHtml() {
    const pts = state.ingest.points.length ? state.ingest.points : ING_POINTS;
    const group = (title, arr) =>
      arr.length
        ? `<p class="eyebrow mt-16">${title} · ${arr.length} 处</p>
           <div class="card mt-8 tight-pad">${arr
             .map(
               (p) => `<div class="ing-pt">
                 <span class="grow body">${esc(p.text)}</span>
                 <span class="chip plain ing-loc">${esc(p.at)}</span>
               </div>`,
             )
             .join('')}</div>`
        : '';
    const plan = (state.ingest.plan && state.ingest.plan.length ? state.ingest.plan : ING_PLAN).map(
      (p) => `<div class="ing-pt">
        <span class="ing-when">${esc(p.at)}</span>
        <span class="grow body">${esc(p.text)}</span>
        <button class="chev" data-act="go" data-go="${p.to}" aria-label="去${esc(p.at)}">${icon('chev')}</button>
      </div>`,
    ).join('');
    return `
      <p class="micro mt-8">AI 导入 · ${state.ingest.demo ? '演示材料' : '本地材料'} · ${esc(state.ingest.at || '刚刚')}</p>
      <h2 class="display" style="font-size:26px">找到 ${pts.length} 处重点，已经排好</h2>
      <p class="body mt-6" style="color:var(--ink-2)">重点写进了知识点，计划排进了今天 —— 不用你重新整理一遍。点任意一条重点，AI 会用这份材料说明它是什么。</p>
      ${group('语音里', pts.filter((p) => p.src === '语音'))}
      ${group('照片里', pts.filter((p) => p.src === '照片'))}
      ${group('课件里', pts.filter((p) => p.src === 'PPT'))}
      <p class="eyebrow mt-20">今天已经替你排好</p>
      <div class="card mt-8 tight-pad">${plan}</div>
      <div class="row gap-8 mt-16">
        <button class="btn primary" style="flex:1.4" data-act="ingAccept">${state.ingest.saved ? '再看一遍知识点' : '收下，去知识点'}</button>
        <button class="btn ghost" style="flex:1" data-act="ingAgain">再扫一遍</button>
      </div>
      <p class="footnote mt-16">这些重点来自随项目附带的这一讲样例材料，不是从你刚选的文件里读出来的；没联网、没上传。</p>`;
  }

  // ---------------- 真实材料：只用本地算得出的东西，不假装读懂了内容

  const ING_KIND = { photo: '照片', voice: '录音', ppt: '课件', file: '文件' };
  function cancelIngRun(render = true) {
    const active = ingestRunBusy || (state.ingest && state.ingest.phase === 'rec') || !!ingestBatchController;
    if (!active) return false;
    cancelIngestBatch('整理已取消，可重新开始这一批。');
    if (render && state.overlay === 'ingest') renderOverlay();
    return true;
  }

  function ingKindOf(name, type) {
    const n = (name || '').toLowerCase();
    const t = type || '';
    if (/^image\//.test(t) || /\.(jpg|jpeg|png|webp|heic|heif|bmp|gif|avif)$/.test(n)) return 'photo';
    if (/^audio\//.test(t) || /\.(m4a|mp3|wav|aac|ogg|oga|opus|webm|flac|amr|3gp|3gpp|wma|aiff|aif|aifc|caf|mka)$/.test(n)) return 'voice';
    if (/\.(ppt|pptx|pdf|doc|docx|key)$/.test(n) || /pdf|presentation|word/.test(t)) return 'ppt';
    return 'file';
  }

  function ingRealFiles(files) {
    const arr = Array.from(files || []);
    if (!arr.length) {
      toast('没选到文件');
      return;
    }
    const batch = createIngestBatch();
    const { batchId, token } = batch;
    const list = arr.map((f, i) => ({
      name: f.name || '材料',
      kind: ingKindOf(f.name, f.type),
       sourceDocId: batchId + ':doc:' + i,
      size: f.size || 0,
      dur: 0,
      thumb: '',
      blob: f,
    }));
    state.ingest.real = list;
    state.ingest.demo = false;
    state.ingest.phase = 'real';
    state.ingest.points = [];
    state.ingest.texts = [];
    state.ingest.plan = [];
    state.ingest.saved = false;
    if (state.overlay !== 'ingest') openOverlay('ingest');
    else renderOverlay();
    // 逐个读：照片缩成缩略图、录音只读时长；都不上传。关闭/重选会取消未完成读取。
    arr.forEach((f, i) => {
      const item = list[i];
      if (item.kind === 'photo') {
        const h = { reader: null, image: null, audio: null, url: '' };
        ingestReadHandles.add(h);
        const rd = new FileReader();
        h.reader = rd;
        rd.onload = () => {
          rd.onload = rd.onerror = rd.onabort = null;
          h.reader = null;
          if (!isIngestBatchCurrent(batchId, token)) { closeIngestReadHandle(h); return; }
          const img = new Image();
          h.image = img;
          img.onload = () => {
            if (!isIngestBatchCurrent(batchId, token)) { closeIngestReadHandle(h); return; }
            const k = Math.min(1, 640 / Math.max(img.width, img.height));
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(img.width * k));
            cv.height = Math.max(1, Math.round(img.height * k));
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            item.thumb = cv.toDataURL('image/jpeg', 0.7);
            closeIngestReadHandle(h);
            if (isIngestBatchCurrent(batchId, token) && state.ingest.phase === 'real') renderOverlay();
          };
          img.onerror = () => closeIngestReadHandle(h);
          img.src = String(rd.result);
        };
        rd.onerror = rd.onabort = () => closeIngestReadHandle(h);
        try { rd.readAsDataURL(f); } catch (e) { closeIngestReadHandle(h); }
      } else if (item.kind === 'voice') {
        const h = { reader: null, image: null, audio: null, url: '' };
        ingestReadHandles.add(h);
        try {
          h.url = URL.createObjectURL(f);
          const au = new Audio();
          h.audio = au;
          au.preload = 'metadata';
          au.onloadedmetadata = () => {
            if (!isIngestBatchCurrent(batchId, token)) { closeIngestReadHandle(h); return; }
            item.dur = au.duration || 0;
            closeIngestReadHandle(h);
            if (isIngestBatchCurrent(batchId, token) && state.ingest.phase === 'real') renderOverlay();
          };
          au.onerror = () => closeIngestReadHandle(h);
          au.src = h.url;
        } catch (e) {
          closeIngestReadHandle(h);
        }
      }
    });
  }

  /** 清单直塞（测试和命令行用；不做真实解码） */
  function ingestRealList(list) {
    const batch = createIngestBatch();
    state.ingest.real = (list || []).map((f, i) => ({
      name: f.name || '材料',
      kind: f.kind || 'file',
      sourceDocId: f.sourceDocId || batch.batchId + ':doc:' + i,
      size: f.size || 0,
      dur: f.dur || 0,
      thumb: f.thumb || '',
      blob: f.blob || null,
    }));
    state.ingest.demo = false;
    state.ingest.phase = 'real';
    state.ingest.points = [];
    state.ingest.texts = [];
    state.ingest.plan = [];
    state.ingest.saved = false;
    state.ingest.cancelNote = '';
    if (state.overlay !== 'ingest') openOverlay('ingest');
    else renderOverlay();
  }

  /** 真实文件的识别：OCR 认字、ASR 听写。都是本机 WASM，文件不出设备 */
  const ING_STEPS_REC = [
    { t: '认字', d: '照片走 OCR（中文 + 英文）；只认字，不猜意思' },
    { t: '听写', d: '录音走语音识别，标「机器转写」，错字你自己勾' },
    { t: '记下来', d: '按出处列：哪张照片第几行、哪段录音第几句' },
  ];

  function recLabel(f) {
    const r = f.rec || { s: 'wait' };
    const deck = f.kind === 'ppt' || f.kind === 'file';
    if (r.s === 'run') {
      if (f.kind === 'voice') return r.partial ? '在听：' + r.partial.slice(-16) : '在听…';
      return deck ? '在读课件…' : '在认字…';
    }
    if (r.s === 'done') {
      const head = deck ? '读出 ' : f.kind === 'voice' ? '听写 ' : '认字 ';
      return head + r.n + ' 字' + (r.ms ? ' · ' + (r.ms / 1000).toFixed(1) + ' 秒' : '') + (r.conf ? ' · 把握 ' + r.conf + '%' : '');
    }
    if (r.s === 'fail') return '没成：' + (r.why || '未知原因');
    if (r.s === 'skip') return r.why || '这份读不了文字';
    return '等着';
  }

  function ingRecHtml() {
    const list = state.ingest.real || [];
    const rows = list
      .map((f) => {
        const r = f.rec || { s: 'wait' };
        return `<div class="ing-step ${r.s === 'done' ? 'done' : ''} ${r.s === 'run' ? 'on' : ''}">
          <span class="ing-dot">${r.s === 'done' ? icon('check-sm') : r.s === 'run' ? '<i class="blip"></i>' : ''}</span>
          <span class="grow stack gap-2" style="align-items:flex-start">
            <span class="body">${esc(f.name)}</span>
            <span class="micro">${esc(recLabel(f))}</span>
          </span>
          <span class="micro">${ING_KIND[f.kind] || '文件'}</span>
        </div>`;
      })
      .join('');
    const done = list.filter((f) => f.rec && (f.rec.s === 'done' || f.rec.s === 'fail' || f.rec.s === 'skip')).length;
    const pct = list.length ? Math.round((done / list.length) * 100) : 0;
    return `
      <div class="card mt-8 tight-pad">
        <div class="row between">
          <p class="eyebrow">正在识别 · 本机 WASM</p>
          <span class="pill">${icon('timer')}<b>${done}/${list.length}</b></span>
        </div>
        ${rows}
        <div class="ing-bar mt-12"><i style="width:${pct}%"></i></div>
      </div>
      <p class="footnote mt-16">OCR 在浏览器里跑（Tesseract · chi_sim），语音在浏览器里跑（Vosk · small-cn）：文件没上传，只是这一页会占一点内存。</p>`;
  }

  /** 识别出的正文 → 可以摆出来的「重点」：只按行/句切，不改写、不补全 */
  function pointsFromTexts(texts) {
    const out = [];
    (texts || []).forEach((t) => {
      const voice = t.kind === '录音转写';
      const deck = t.kind === '课件文字';
      const sourceFile = String(t.name || '导入材料');
       const sourceId = String(t.sourceId || '').trim();
      const parts = String(t.text || '')
        .split(voice ? /[。！？!?\n]/ : /\n/)
        .map((x) => x.trim())
        .filter((x) => x.replace(/\s/g, '').length >= 4);
      parts.slice(0, 8).forEach((text, i) => {
        const page = deck && Array.isArray(t.pages) && t.pages.length ? Number(t.pages[Math.min(i, t.pages.length - 1)].page) || null : null;
        const at = voice ? '录音 · 第 ' + (i + 1) + ' 句' : deck ? '课件 · 第 ' + (page || i + 1) + ' 页 · 第 ' + (i + 1) + ' 行' : '照片 · 第 ' + (i + 1) + ' 行';
        out.push({ src: voice ? '语音' : deck ? 'PPT' : '照片', at, text, sourceFile, sourceId, fileName: sourceFile, page, sec: null, evidence: { kind: t.kind || '导入文字', sourceFile, sourceId, locator: at, quote: text, page, sec: null } });
      });
    });
    return out.slice(0, 24);
  }

  function newIngestBatch() { return 'ing-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }

  function pointLocation(point, index) {
    const at = String(point && point.at || '');
    const secRaw = point && (point.sec != null ? point.sec : point.seconds);
    let sec = Number.isFinite(Number(secRaw)) ? Number(secRaw) : null;
    if (sec == null) { const m = at.match(/(?:^|\D)(\d{1,3}):(\d{2})(?:\D|$)/); if (m) sec = Number(m[1]) * 60 + Number(m[2]); }
    const pageRaw = point && (point.page != null ? point.page : point.pageNo);
    let page = Number.isFinite(Number(pageRaw)) ? Number(pageRaw) : null;
    if (page == null) { const m = at.match(/(?:p\.?|第\s*)(\d+)(?:\s*页)?/i); if (m) page = Number(m[1]); }
    return { sec: sec == null || sec < 0 ? null : sec, page: page == null || page < 0 ? null : page, index };
  }

  function projectIngest() {
    const ing = state.ingest || {}, points = Array.isArray(ing.points) ? ing.points : [], plan = Array.isArray(ing.plan) ? ing.plan : [];
    const batchId = ing.batchId || (ing.batchId = newIngestBatch());
    state.segments = state.segments.filter((s) => !(s && s.origin === 'ingest' && s.originBatchId === batchId));
    state.todos = state.todos.filter((td) => !(td && td.origin === 'ingest' && td.originBatchId === batchId));
    const baseMs = Number(state.scene.endMs) || 0;
    const imported = points.map((p, i) => {
      const loc = pointLocation(p, i), sourceFile = String(p.sourceFile || p.fileName || p.name || (ing.demo ? '演示材料' : '导入材料')), sourceId = String(p.sourceId || '');
      const startMs = loc.sec == null ? baseMs + i * 1000 : Math.round(loc.sec * 1000);
      const next = points[i + 1] ? pointLocation(points[i + 1], i + 1) : null, nextMs = next && next.sec != null ? Math.round(next.sec * 1000) : startMs + 30000;
      const evidence = { ...(p.evidence || {}), kind: (p.evidence && p.evidence.kind) || 'ingest', sourceFile: (p.evidence && p.evidence.sourceFile) || sourceFile, sourceId: (p.evidence && p.evidence.sourceId) || sourceId, locator: (p.evidence && p.evidence.locator) || String(p.at || ''), quote: (p.evidence && p.evidence.quote) || String(p.text || '') };
      if (loc.page != null && evidence.page == null) evidence.page = loc.page;
      if (loc.sec != null && evidence.sec == null) evidence.sec = loc.sec;
      return { id: 'ing:' + batchId + ':' + i, startMs, endMs: Math.max(startMs + 1000, nextMs > startMs ? nextMs : startMs + 30000), text: String(p.text || ''), conf: Number.isFinite(Number(p.conf)) ? Number(p.conf) : 0.82, pageTurn: loc.page != null, page: loc.page, sec: loc.sec, src: String(p.src || '导入'), sourceFile, sourceId, fileName: sourceFile, at: String(p.at || ''), evidence, trace: { batchId, point: i, sourceId, sourceFile, page: loc.page, sec: loc.sec, at: String(p.at || '') }, origin: 'ingest', originBatchId: batchId };
    });
    state.segments.push(...imported);
    state.todos.push(...plan.map((p, i) => ({ id: 'ing:todo:' + batchId + ':' + i, text: String(p.text || ''), meta: [String(p.at || ''), '导入计划'].filter(Boolean).join(' · '), to: p.to || 'today', at: p.at || '', origin: 'ingest', originBatchId: batchId, evidence: { kind: 'ingest-plan', sourceFile: String(p.sourceFile || (ing.demo ? '演示材料' : '导入材料')), locator: String(p.at || ''), quote: String(p.text || '') } })));
    if (imported.length) state.scene.durationMs = Math.max(state.scene.durationMs || 0, ...imported.map((s) => s.endMs));
    return { segments: imported.length, todos: plan.length, batchId };
  }
  function ingPlanFrom(pts) {
    const first = pts[0] ? pts[0].text.slice(0, 14) : '';
    const deck = pts.some((p) => p.src === 'PPT');
    const voice = pts.some((p) => p.src === '语音');
    const back = deck && voice ? '回看课件里的那几行、录音里那几句，错字顺手改掉' : deck ? '回看课件里读出的那几行' : voice ? '回听录音转出的那几句，错字顺手改掉' : '回看照片里认出的那几行，错字顺手改掉';
    return [
      {
        at: '现在',
        text: pts.length ? `把认出来的 ${pts.length} 处过一遍（从「${first}…」开始）` : '还没认出能用的重点',
        to: 'timeline',
      },
      { at: '明早 8:00', text: back, to: 'ingest' },
    ];
  }

  async function ingRealRun() {
    if (ingestRunBusy) {
      toast('正在整理上一批材料，请等它结束或重新导入');
      return;
    }
    const list = state.ingest.real || [];
    if (!list.length) {
      toast('先选至少一份材料');
      return;
    }
    if (list.some((f) => !f || !f.blob)) {
      toast('刷新后原文件不会保留，请重新选择文件');
      resetImportPicker();
      return;
    }
    const batch = ensureIngestBatch();
    const run = createIngestRun(batch);
    if (!run) {
      toast('正在整理上一批材料，请等它结束或重新导入');
      return;
    }
    const { batchId, token } = run;
    const recog = window.ShikeRecog;
    const signal = run.controller.signal;
    const current = () => ingestRunController === run && state.ingest.batchId === run.batchId && state.ingest.batchToken === run.token && isIngestRunCurrent(run);
    const stopIfStale = () => {
      if (!current() || (signal && signal.aborted)) {
        const e = new Error('导入已取消');
        e.name = 'AbortError';
        throw e;
      }
    };
    state.ingest.phase = 'rec';
    state.ingest.step = 0;
    state.ingest.points = [];
    state.ingest.texts = [];
    state.ingest.plan = [];
    state.ingest.saved = false;
    state.ingest.cancelNote = '';
    if (!state.ingest.at) state.ingest.at = '刚刚';
    list.forEach((f) => { f.rec = { s: 'wait' }; });
    if (state.overlay !== 'ingest') openOverlay('ingest');
    else renderOverlay();
    const texts = [];
    try {
      stopIfStale();
      let p;
      try {
        p = recog ? await recog.probe(signal) : null;
      } catch (e) {
        stopIfStale();
        p = { ocr: false, asr: false, why: { ocr: '识别组件探测失败：' + String((e && e.message) || '请重试'), asr: '识别组件探测失败：' + String((e && e.message) || '请重试') } };
      }
      stopIfStale();
      if (!p) p = { ocr: false, asr: false, why: { ocr: '识别层没加载（js/recog.js）', asr: '识别层没加载（js/recog.js）' } };
      for (const f of list) {
        stopIfStale();
        if (f.kind === 'photo') {
          if (!p.ocr) {
            f.rec = { s: 'fail', why: (p.why && p.why.ocr) || 'OCR 识别组件不可用，请稍后重试' };
            renderOverlay();
            continue;
          }
          f.rec = { s: 'run' };
          renderOverlay();
          try {
            const r = await recog.ocrBlob(f.blob, () => {});
            stopIfStale();
            if (!r.text) f.rec = { s: 'fail', why: '照片太糊或太暗，没认出字；换一张或把镜头放正再拍' };
            else {
              f.rec = { s: 'done', n: r.text.replace(/\s/g, '').length, ms: r.ms, conf: r.conf, text: r.text };
              texts.push({ kind: '照片文字', name: f.name, sourceId: f.sourceDocId, text: r.text, engine: r.engine });
            }
          } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            stopIfStale();
            f.rec = { s: 'fail', why: (e && e.message) || '认出错了' };
          }
        } else if (f.kind === 'voice') {
          if (!p.asr) {
            f.rec = { s: 'fail', why: (p.why && p.why.asr) || '语音识别组件不可用，请稍后重试' };
            renderOverlay();
            continue;
          }
          f.rec = { s: 'run', partial: '' };
          renderOverlay();
          try {
            const r = await recog.asrBlob(f.blob, (part) => {
              if (isIngestRunCurrent(run)) f.rec.partial = part;
            }, { signal });
            stopIfStale();
            f.rec = { s: 'done', n: (r.text || '').replace(/\s/g, '').length, ms: r.ms, text: r.text };
            if (r.text) texts.push({ kind: '录音转写', name: f.name, sourceId: f.sourceDocId, text: r.text, engine: r.engine });
          } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            stopIfStale();
            f.rec = { s: 'fail', why: (e && e.message) || '听写出错' };
          }
        } else if (f.kind === 'ppt' || f.kind === 'file') {
          if (!recog || typeof recog.docBlob !== 'function') {
            f.rec = { s: 'fail', why: '识别层没加载（js/recog.js），课件读不了' };
            renderOverlay();
            continue;
          }
          f.rec = { s: 'run' };
          renderOverlay();
          try {
            const r = await recog.docBlob(f.blob, f.name);
            stopIfStale();
            if (!r.text) f.rec = { s: 'fail', why: '这份课件里没有文字（可能全是图片）；要重点请拍下来再导' };
            else {
              f.rec = { s: 'done', n: r.text.replace(/\s/g, '').length, ms: r.ms, text: r.text, pages: r.pages };
              texts.push({ kind: '课件文字', name: f.name, sourceId: f.sourceDocId, text: r.text, engine: r.engine, pages: r.pages });
            }
          } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            stopIfStale();
            f.rec = { s: 'fail', why: (e && e.message) || '课件读不出来' };
          }
        } else {
          f.rec = { s: 'skip', why: '这份格式这一版读不了文字' };
        }
        stopIfStale();
        renderOverlay();
      }
      stopIfStale();
      state.ingest.texts = texts;
      state.ingest.points = pointsFromTexts(texts);
      state.ingest.plan = ingPlanFrom(state.ingest.points).map((p) => ({ ...p, sourceFile: texts[0] && texts[0].name ? texts[0].name : '导入材料' }));
      stopIfStale();
      state.ingest.phase = 'done';
      renderOverlay();
      render();
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      if (!isIngestRunCurrent(run)) return;
      state.ingest.phase = 'real';
      state.ingest.cancelNote = '整理没有完成，可重新开始这一批。';
      toast('整理失败：' + String((e && e.message) || '识别层出错').slice(0, 60));
      renderOverlay();
    } finally {
      if (run.unlink) run.unlink();
      if (ingestRunController === run) ingestRunController = null;
      if (ingestRunController === null) ingestRunBusy = false;
    }
  }

  function ingRealHtml() {
    const list = state.ingest.real || [];
    const needsReselect = list.length > 0 && list.some((f) => !f || !f.blob);
    const rows = list
      .map(
        (f) => `<div class="ing-pt">
          <span class="grow stack gap-2" style="align-items:flex-start">
            <span class="body">${esc(f.name)}</span>
            <span class="micro">${ING_KIND[f.kind] || '文件'}${
              f.dur ? ' · ' + SK.mmss(f.dur * 1000) : f.size ? ' · ' + Math.max(1, Math.round(f.size / 1024)) + ' KB' : ''
            }</span>
          </span>
          <span class="chip plain">${f.thumb ? '已缩图' : '待读'}</span>
        </div>`,
      )
      .join('');
    return `
      <div class="seg mt-8">${Object.keys(ING_SRC)
        .map((k) => `<button data-act="ingSrc" data-k="${k}" class="${state.ingest.src === k ? 'on' : ''}">${ING_SRC[k]}</button>`)
        .join('')}</div>
      <p class="eyebrow mt-16">你选的 ${list.length} 份材料</p>
      <div class="card mt-8 tight-pad">${rows || '<p class="body">还没选到文件。</p>'}</div>
      <p class="note mt-12">这一版会真读：照片走本机 OCR（Tesseract · 中文+英文），录音走本机听写（Vosk · 中文），.pptx / .docx 直接读课件正文；旧版 .ppt、PDF、.key 没有解析器，只记文件名 —— 读不出来的会逐份说清原因。</p>
      ${needsReselect ? `<p class="note mt-12">${esc(state.ingest.cancelNote || '刷新后原文件不会保留，请重新选择文件后再开始整理。')}</p>` : ''}
      <div class="row gap-8 mt-16">
        <button class="btn primary" style="flex:1.4" data-act="ingStartReal" ${list.length && !needsReselect ? '' : 'disabled'}>${needsReselect ? '请重新选择文件' : '开始整理'}</button>
        <button class="btn ghost" style="flex:1" data-act="ingPick">重新导入</button>
      </div>
      <p class="footnote mt-12">上面那条「用演示材料」是随项目附带的样例，会给出 14 处重点。</p>`;
  }

  function ingRealDoneHtml() {
    const list = state.ingest.real || [];
    const texts = state.ingest.texts || [];
    const pts = state.ingest.points || [];
    const plan = state.ingest.plan && state.ingest.plan.length ? state.ingest.plan : ingPlanFrom(pts);
    const okN = list.filter((f) => f.rec && f.rec.s === 'done').length;
    const chars = list.reduce((n, f) => n + ((f.rec && f.rec.n) || 0), 0);
    const books = texts
      .map(
        (t) => `<div class="card mt-8 tight-pad" data-rec-text="1">
          <p class="eyebrow">${esc(t.kind)} · ${esc(t.name)}</p>
          <p class="body mt-6" style="white-space:pre-wrap">${esc(t.text.slice(0, 220))}${t.text.length > 220 ? '…' : ''}</p>
          <p class="micro mt-6">${esc(t.engine || '本机识别')} · 机器识的，错字按原文改</p>
        </div>`,
      )
      .join('');
    const planRows = plan
      .map(
        (p) => `<div class="ing-pt">
          <span class="ing-when">${esc(p.at)}</span>
          <span class="grow body">${esc(p.text)}</span>
          <button class="chev" data-act="go" data-go="${p.to}" aria-label="去${esc(p.at)}">${icon('chev')}</button>
        </div>`,
      )
      .join('');
    const ptsRows = pts
      .slice(0, 12)
      .map((p) => `<div class="ing-pt"><span class="grow body">${esc(p.text)}</span><span class="chip plain ing-loc">${esc(p.at)}</span></div>`)
      .join('');
    // 读不了的那几份：逐份说清是哪一份、为什么 —— 不管有没有认出字都摆出来
    const badRows = list
      .filter((f) => f.rec && (f.rec.s === 'fail' || f.rec.s === 'skip'))
      .map(
        (f) => `<div class="ing-pt" data-rec-bad="1">
          <span class="grow stack gap-2" style="align-items:flex-start">
            <span class="body">${esc(f.name)}</span>
            <span class="micro">${esc((f.rec && f.rec.why) || '这份读不了文字')}</span>
          </span>
          <span class="chip plain">${esc(ING_KIND[f.kind] || '文件')}</span>
        </div>`,
      )
      .join('');
    const badN = list.filter((f) => f.rec && (f.rec.s === 'fail' || f.rec.s === 'skip')).length;
    const hasPhoto = list.some((f) => f.kind === 'photo');
    // 空态只说这次真正的原因：全是照片才提「太糊」，只有课件/PDF 就说格式，别把课件说成照片
    const emptyWhy =
      chars > 0
        ? '认出了字，但每一行都太短（不到 4 个字），没有能当重点的句子；可以把这几行合并成一句再导一次。'
        : hasPhoto
          ? '这次没认出字：照片太糊或太暗，换一张、或把镜头放正再拍。'
          : badN
            ? '这批材料没读出文字，原因见上面每一份的说明（不是照片的问题）。'
            : '这次没读出文字。';
    return `
      <p class="micro mt-8">AI 导入 · 本机识别 · ${esc(state.ingest.at || '刚刚')}</p>
      <h2 class="display" style="font-size:26px">认出 ${chars} 字，${pts.length} 处能对上出处</h2>
      <p class="body mt-6" style="color:var(--ink-2)">${okN} 份材料读出了文字${
        okN < list.length ? '，' + (list.length - okN) + ' 份没读出（下面写了为什么）' : ''
      }。只按行/句切，没有改写，也没有编重点。</p>
      ${books}
      ${
        badRows
          ? `<p class="eyebrow mt-20">没读出的 · ${badN} 份</p><div class="card mt-8 tight-pad">${badRows}</div>`
          : ''
      }
      <p class="eyebrow mt-20">能用的重点 · ${pts.length} 处</p>
      <div class="card mt-8 tight-pad">${ptsRows || `<p class="body">${esc(emptyWhy)}</p>`}</div>
      <p class="eyebrow mt-20">排给你</p>
      <div class="card mt-8 tight-pad">${planRows}</div>
      <div class="row gap-8 mt-16">
        <button class="btn primary" style="flex:1.4" data-act="ingAccept">${state.ingest.saved ? '再看一遍知识点' : '收下，去知识点'}</button>
        <button class="btn ghost" style="flex:1" data-act="ingPick">重新导入</button>
      </div>
      <p class="footnote mt-16">都在本机算的：照片、录音没上传；刷新后原文件不会保留，要再识别请重新选择文件。</p>`;
  }

  function ovlIngest() {
    const head = ovlHeadHtml('AI 导入', '图片、PPT、语音，进来就整理好');
    const ph = state.ingest.phase;
    const body =
      ph === 'idle'
        ? ingIdleHtml()
        : ph === 'real'
          ? ingRealHtml()
          : ph === 'scan'
            ? ingScanHtml()
            : ph === 'rec'
              ? ingRecHtml()
              : state.ingest.demo
                ? ingDoneHtml()
                : ingRealDoneHtml();
    return { head, body };
  }

  let ingTimer = 0;

  function ingFinish() {
    clearTimeout(ingTimer);
    ingTimer = 0;
    const steps = state.ingest.demo ? ING_STEPS : ING_STEPS_REAL;
    if (!state.ingest.batchId || !ingestBatchController) createIngestBatch();
    state.ingest.phase = 'done';
    state.ingest.step = steps.length;
    // 只有演示材料才有一份固定的「重点」；真实文件不编，宁可少给
    if (state.ingest.demo && !state.ingest.points.length) state.ingest.points = ING_POINTS.map((p) => ({ ...p, sourceFile: '演示材料', fileName: '演示材料', evidence: { kind: 'demo', sourceFile: '演示材料', locator: p.at, quote: p.text } }));
    if (state.ingest.demo && !state.ingest.plan.length) state.ingest.plan = ING_PLAN.map((p) => ({ ...p, sourceFile: '演示材料' }));
    if (!state.ingest.at) state.ingest.at = '刚刚';
    renderOverlay();
  }

  /** 演示材料三步各停 900ms；真实文件只在本地算，600ms 就够 */
  function ingScan(demo) {
    const isDemo = demo !== false;
    clearTimeout(ingTimer);
    state.ingest.demo = isDemo;
    state.ingest.phase = 'scan';
    state.ingest.step = 0;
    state.ingest.saved = false;
    createIngestBatch();
    state.ingest.points = isDemo ? ING_POINTS.map((p) => ({ ...p, sourceFile: '演示材料', fileName: '演示材料', evidence: { kind: 'demo', sourceFile: '演示材料', locator: p.at, quote: p.text } })) : [];
    state.ingest.plan = isDemo ? ING_PLAN.map((p) => ({ ...p, sourceFile: '演示材料' })) : [];
    if (state.overlay !== 'ingest') openOverlay('ingest');
    else renderOverlay();
    const steps = isDemo ? ING_STEPS : ING_STEPS_REAL;
    const gap = isDemo ? 900 : 600;
    const tick = () => {
      if (state.overlay !== 'ingest' || state.ingest.phase !== 'scan') return;
      state.ingest.step += 1;
      if (state.ingest.step >= steps.length) {
        ingFinish();
        render();
        return;
      }
      renderOverlay();
      ingTimer = setTimeout(tick, gap);
    };
    ingTimer = setTimeout(tick, gap);
  }

  // ---------------------------------------------------------------- 知识点说明（点一条 → AI 用这份材料讲清它是什么）

  /** 这条知识点现在还在不在（重新导入过材料，index 会变，所以再按 id 兜一次） */
  function explainRow() {
    const ex = state.explain;
    if (!ex) return null;
    const rows = knowledgeRows();
    return rows[ex.i] || rows.find((r) => String(r.id) === String(ex.id)) || null;
  }

  /** 找回这条知识点对应的本地识别文档；全文只从本机保存的原始识别结果读取。 */
  function rawMaterialForRow(row) {
    const texts = Array.isArray(state.ingest && state.ingest.texts) ? state.ingest.texts : [];
    if (!row || !texts.length) return null;
    const sameId = row.sourceId && texts.find((t) => String(t.sourceId || '') === String(row.sourceId));
    if (sameId) return sameId;
    const sameName = texts.filter((t) => String(t.name || '') === String(row.sourceFile || ''));
    return sameName.find((t) => String(t.text || '').includes(String(row.text || ''))) || sameName[0] || null;
  }

  /** 原始材料独立于 AI 回答展示；AI 超时/离线时这一块仍然存在。 */
  function rawMaterialHtml(row) {
    const doc = rawMaterialForRow(row);
    if (!doc) {
      return `<div class="card raw-material mt-8" data-explain-raw="1">
        <div class="row gap-6 align-center"><span class="chip plain">原始材料</span><span class="micro">${esc(row.sourceFile)}</span></div>
        <p class="body mt-8">当前保存了这条知识的原文摘录。重新选择原文件后，可在这里查看完整识别内容。</p>
      </div>`;
    }
    const pages = Array.isArray(doc.pages) && doc.pages.length
      ? doc.pages.filter((p) => String(p && p.text || '').trim())
      : [{ page: null, text: String(doc.text || '') }];
    const pageHtml = pages.map((p, i) => `<div class="raw-page${i ? ' mt-12' : ''}">
      ${p.page != null ? `<p class="micro raw-page-label">第 ${esc(p.page)} 页</p>` : ''}
      <p class="body raw-text">${esc(String(p.text || ''))}</p>
    </div>`).join('');
    return `<details class="card raw-material mt-8" data-explain-raw="1" open>
      <summary><span class="row gap-6"><span class="chip ${KNOWLEDGE_SOURCE[normalizeSource(doc.kind)].cls}">原始材料</span><span class="micro raw-material-name">${esc(doc.name || row.sourceFile)}</span></span><span class="raw-toggle micro">收起</span></summary>
      <div class="raw-material-body mt-8">${pageHtml || '<p class="micro">这份材料没有可显示的文字。</p>'}</div>
    </details>`;
  }

  /** 喂给服务的材料：这条本身 + 同一份材料里的其他行（它得看到上下文才敢解释） */
  function explainDocs(row) {
    const rows = knowledgeRows();
    const mk = (r) => ({
      id: 'kp:' + r.index,
      kind: (KNOWLEDGE_SOURCE[r.source] || KNOWLEDGE_SOURCE.other).label,
      meta: (r.detailAt || r.at || '导入材料') + ' · ' + r.sourceFile,
      go: 'check',
      text: r.quote || r.text,
    });
    const same = rows.filter((r) => r.index !== row.index && r.sourceFile === row.sourceFile);
    const rest = rows.filter((r) => r.index !== row.index && r.sourceFile !== row.sourceFile);
    return [mk(row)]
      .concat(same.slice(0, 6).map(mk), rest.slice(0, 2).map(mk))
      .slice(0, 8);
  }

  function explainQuestion(q) {
    return q || '这条知识是什么？只用这份材料讲清楚：它说的是什么、原文怎么写的、出处在哪。';
  }

  /** 连不上 AI 时的降级：不做解释，只把原文摆出来（口径和「问这一讲」一样） */
  function explainLocal(row) {
    return {
      ok: true,
      src: 'local',
      kind: (KNOWLEDGE_SOURCE[row.source] || KNOWLEDGE_SOURCE.other).label,
      meta: (row.detailAt || row.at || '导入材料') + ' · ' + row.sourceFile,
      text: row.text,
      go: 'check',
      others: [],
    };
  }

  async function explainResolve(row, q) {
    const docs = explainDocs(row);
    if (!QA.offline) {
      try {
        return await qaAsk(explainQuestion(q), docs);
      } catch (e) {
        state.qa.status = 'down';
        state.qa.note = String((e && e.message) || '没连上');
      }
    }
    return explainLocal(row);
  }

  function explainFollowups(a) {
    const out = [];
    const push = (q) => {
      const t = String(q || '').trim();
      if (t && out.indexOf(t) < 0 && t.length >= 6) out.push(t);
    };
    const cite = a && a.cites && a.cites[0];
    if (cite && cite.quote) push('「' + String(cite.quote).slice(0, 12) + '」是在说什么？');
    push('这份材料里还有哪些和它相关的重点？');
    push('这一条的原文是怎么写的？');
    return out.slice(0, 3);
  }

  function explainFollowHtml(a) {
    const list = explainFollowups(a);
    if (!list.length) return '';
    const chips = list
      .map((q) => `<button class="chip plain" data-act="explainSeed" data-q="${esc(q)}">${esc(q)}</button>`)
      .join('');
    return `<div class="mt-8" data-follow="1"><p class="micro">接着问</p><div class="row wrap gap-6 mt-6">${chips}</div></div>`;
  }

  function explainLocalHtml(a) {
    return `<div class="card ans-card tight-pad" data-src="local">
      <div class="row gap-6 align-center"><span class="chip blue">${esc(a.kind)}</span><span class="micro">${esc(a.meta)}</span></div>
      <p class="body mt-8 quote">“${esc(a.text)}”</p>
      <p class="micro mt-8" style="color:var(--ink-2)">AI 服务没连上，先给你看原文：这条是从这份材料里原样摘出来的，没有改写。</p>
    </div>`;
  }

  function explainAnsHtml(a) {
    if (a && a.pending) {
      return `<div class="card ans-card tight-pad" data-src="pending" data-pending="1">
        <div class="think"><i></i><i></i><i></i><span class="micro">在翻这份材料</span></div>
      </div>`;
    }
    if (!a) return '';
    if (a.ok === false) {
      return `<div class="card ans-card tight-pad" data-src="local"><p class="body" style="color:var(--ink-2)">${esc(a.why || '这份材料里没有能回答的原文。')}</p></div>`;
    }
    if (a.src === 'remote') return qaAnsHtml(a);
    return explainLocalHtml(a);
  }

  /** 不带参数 = 第一次说明；带参数 = 追问。追问进 log，说明本身存在 ex.a */
  async function explainGo(q) {
    const ex = state.explain;
    if (!ex || ex.busy) return;
    const row = explainRow();
    if (!row) {
      renderOverlay();
      return;
    }
    const isAsk = !!q;
    let log = null;
    if (isAsk) {
      log = Array.isArray(ex.log) ? ex.log : (ex.log = []);
      log.push({ q, a: { pending: true } });
      ex.q = '';
    } else {
      ex.a = { pending: true };
      ex.pending = true;
    }
    ex.busy = true;
    renderOverlay();
    if (isAsk) askScrollBottom();
    let a;
    try {
      a = await explainResolve(row, q);
    } catch (e) {
      a = { ok: false, why: '出了点问题：' + String((e && e.message) || e), src: 'local' };
    }
    if (state.explain !== ex) return; // 期间关掉了，或者换了另一条
    if (isAsk) {
      const entry = log[log.length - 1];
      if (entry && entry.a && entry.a.pending) entry.a = a;
    } else {
      ex.a = a;
      ex.pending = false;
    }
    ex.busy = false;
    renderOverlay();
    if (isAsk) askScrollBottom();
  }

  function ovlExplain() {
    const ex = state.explain || {};
    const row = explainRow();
    if (!row) {
      return {
        head: ovlHeadHtml('知识说明', '这条已经不在了'),
        body: `<div class="card mt-8 tight-pad">
          <p class="body">这条知识点已经不在了（可能重新导入过材料）。</p>
          <button class="btn ghost-sm mt-10" data-act="ovlClose">返回</button>
        </div>`,
      };
    }
    const srcMeta = KNOWLEDGE_SOURCE[row.source] || KNOWLEDGE_SOURCE.other;
    const log = Array.isArray(ex.log) ? ex.log : [];
    const busy = !!ex.busy;
    const head = ovlHeadHtml('这条知识是什么', srcMeta.label + ' · ' + row.sourceFile, `<button class="btn ghost-sm" data-act="explainClear">清空追问</button>`);
    const down = state.qa.status === 'down';
    const fb = down
      ? `<div class="card tight-pad mt-12" data-src="fallback">
          <p class="body">AI 服务没连上：下面先给原文，不替你编解释。</p>
          <p class="micro mt-4">${esc(state.qa.note || '连不上 ' + (QA.base || '本机服务'))} · 服务起来后点「重试连接」，再点这条就会用 AI 说明。</p>
          <button class="btn ghost-sm mt-8" data-act="qaRetry">重试连接</button>
        </div>`
      : '';
    const src = `<div class="card mt-8 tight-pad" data-explain-src="1">
        <div class="row gap-6 align-center"><span class="chip ${srcMeta.cls}">${esc(srcMeta.label)}</span><span class="micro">${esc(row.detailAt || row.at || '导入材料')}</span></div>
        <p class="body mt-8">${esc(row.text)}</p>
        ${row.quote && row.quote !== row.text ? `<p class="micro mt-6">原文：“${esc(row.quote)}”</p>` : ''}
        <p class="micro mt-6">${esc(row.sourceFile)}${row.demo ? ' · 演示' : ''}</p>
      </div>`;
    const raw = rawMaterialHtml(row);
    const first = `<p class="eyebrow mt-16">AI 补充说明</p>${explainAnsHtml(ex.a)}${ex.a && !ex.a.pending ? explainFollowHtml(ex.a) : ''}`;
    const thread = log
      .map(
        (m) => `<div class="bub">${esc(m.q)}</div>${explainAnsHtml(m.a)}${m.a && !m.a.pending ? explainFollowHtml(m.a) : ''}`,
      )
      .join('');
    const body = `${fb}${src}${raw}${first}
      ${log.length ? `<p class="eyebrow mt-20">追问</p><div class="thread">${thread}</div>` : ''}
      <div class="askbox mt-16">
        <input id="explainInput" class="field" type="text" placeholder="${busy ? '等它答完再问' : '接着问这条：它怎么来的、和谁有关'}"
          value="${esc(ex.q || '')}" ${busy ? 'disabled' : ''} autocomplete="off">
        <button class="btn primary" data-act="explainSend" ${busy ? 'disabled' : ''}>${busy ? '在想' : '问'}</button>
      </div>
      <p class="footnote mt-16">只拿这份材料回答：每句话都要指回原文，指不回去的那句会被丢掉。</p>`;
    return { head, body };
  }

  /** 课表里点一门课 → 跳到这门课的知识点（按课程名在知识点里筛） */
  function openCourseKnowledge(course) {
    const name = String((course && (course.course || course.name)) || '').trim();
    if (!name) {
      toast('这门课还没有名字');
      return;
    }
    state.knowledge = { ...(state.knowledge || { filter: 'all', q: '', sort: 'ai' }), course: name };
    closeOverlay();
    setTab('check');
    render();
    const key = name.toLowerCase();
    const n = knowledgeRows().filter((r) => [r.text, r.sourceFile, r.at, r.detailAt].join(' ').toLowerCase().includes(key)).length;
    toast(n ? '已跳到「' + name + '」的知识 · ' + n + ' 条' : '「' + name + '」还没有导入材料');
  }

  function ovlAsk() {
    const log = (state.ask && state.ask.log) || [];
    const busy = !!state.ask.busy;
    const sugg = state.checklist
      .filter((c) => c.state === 'unknown')
      .slice(0, 3)
      .map((c) => c.title);
    const intro = log.length
      ? ''
      : `<div class="card tight-pad">
          <p class="body">答这一讲里的东西：转写 ${state.segments.length} 段、待确认 ${state.checklist.length} 件、记忆卡 ${state.cards.length} 张。</p>
          <p class="note mt-6">每句话都要指回一条材料；指不回去的那句会被丢掉，不拿别的课凑。</p>
          <div class="row wrap gap-6 mt-12">${sugg
            .map((q) => `<button class="chip plain" data-act="askSeed" data-q="${esc(q)}">${esc(q)}</button>`)
            .join('')}</div>
        </div>`;
    const thread = log
      .map(
        (m) => `<div class="bub">${esc(m.q)}</div>
        ${askAnsHtml(m.a)}${m.a && !m.a.pending ? askFollowHtml(m.a) : ''}`,
      )
      .join('');
    const head = ovlHeadHtml(
      '问这一讲',
      '只看这一讲的材料',
      `<button class="btn ghost-sm" data-act="askClear">清空</button>`,
    );
    const down = state.qa.status === 'down';
    const fb = down
      ? `<div class="card tight-pad mt-12" data-src="fallback">
          <p class="body">AI 服务没连上：下面的回答是拿这一讲的本地材料找的 —— 口径一样，出处一样要能对上原文。</p>
          <p class="micro mt-4">${esc(state.qa.note || '连不上 ' + (QA.base || '本机服务'))} · 服务起来后点「重试连接」，再问就会用 AI。</p>
          <button class="btn ghost-sm mt-8" data-act="qaRetry">重试连接</button>
        </div>`
      : '';
    const body = `${fb}<div class="askbox">
        <input id="askInput" class="field" type="text" placeholder="${busy ? '等它答完再问' : '问这一讲：某个符号、某一页、哪件待确认'}"
          value="${esc((state.ask && state.ask.q) || '')}" ${busy ? 'disabled' : ''} autocomplete="off">
        <button class="btn primary" data-act="askSend" ${busy ? 'disabled' : ''}>${busy ? '在想' : '问'}</button>
      </div>
      <div class="thread">${intro}${thread}</div>
      <p class="footnote mt-16">答案只来自这一讲：转写、待确认、记忆卡、讲次里有的才答，没有就说没有。</p>`;
    return { head, body };
  }

  function ovlSettings() {
    const p = state.prefs;
    const head = ovlHeadHtml('设置', '只在这台浏览器，不上传');
    const themes = [['paper', '纸白'], ['night', '夜间']]
      .map(([k, label]) => `<button data-act="setTheme" data-k="${k}" class="${p.theme === k ? 'on' : ''}">${label}</button>`)
      .join('');
    const sizes = [['sm', '小'], ['md', '标准'], ['lg', '大']]
      .map(([k, label]) => `<button data-act="setFs" data-k="${k}" class="${p.fs === k ? 'on' : ''}">${label}</button>`)
      .join('');
    const body = `
      <p class="eyebrow mt-8">外观</p>
      <div class="seg mt-8">${themes}</div>
      <p class="eyebrow mt-20">正文字号</p>
      <div class="seg mt-8">${sizes}</div>
      <p class="eyebrow mt-20">时基</p>
      <div class="card mt-8 tight-pad">
        <button class="prow" data-act="sound" style="padding-top:2px;padding-bottom:2px">
          <span class="tile-icon ${p.sound ? 'ok' : ''}">${icon('bolt')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">提示音对齐</span><span class="micro">${p.sound ? '开：锚点落在提示音前后 2 s 内才算对齐' : '关：只用系统时间，省一点电'}</span></span>
          <span class="switch ${p.sound ? 'on' : ''}" aria-hidden="true"></span>
        </button>
        <p class="micro mt-10">现在：${esc(state.clock.tier)} 档 · 可信 ${SK.pct(state.clock.conf)} — ${esc(state.clock.why)}</p>
      </div>
      <p class="eyebrow mt-20">本机保存</p>
      <div class="card mt-8 tight-pad">
        <div class="prow">
          <span class="tile-icon ${state.storeBroken ? '' : 'ok'}">${icon(state.storeBroken ? 'question' : 'check-sm')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">刷新不丢：${state.storeBroken ? '关' : '开'}</span><span class="micro">${state.storeBroken && state.storeError ? esc(state.storeError.detail) : state.storeBroken ? '本机保存不可用；先备份再清理或换普通窗口。' : '待确认、复习打分、待办勾选、导入重点、随手记的录音、偏好都存在这台浏览器' + (state.savedAt ? ' · 上次 ' + hhmm(state.savedAt) : '')}</span></span>
        </div>
        <button class="prow" data-act="wipeStore" style="padding-bottom:2px">
          <span class="tile-icon">${icon('trash')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">清掉本机保存</span><span class="micro">下一条打开回到演示初态（备份文件不受影响）</span></span>
          <span class="chev">${icon('chev')}</span>
        </button>
      </div>
      <p class="eyebrow mt-20">备份与恢复</p>
      <div class="card mt-8 tight-pad">
        <button class="prow" data-act="backup" style="padding-top:2px">
          <span class="tile-icon">${icon('save')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">备份到文件</span><span class="micro">讲次 + 时间轴 + 待确认状态 + 复习盒 + 待办 + 偏好${state.backupAt ? ' · 上次 ' + esc(state.backupAt) : ''}</span></span>
          <span class="chev">${icon('chev')}</span>
        </button>
        <button class="prow" data-act="pickRestore">
          <span class="tile-icon">${icon('download')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">从备份恢复</span><span class="micro">读一个 .json；按 id 合并，不动没有的文件</span></span>
          <span class="chev">${icon('chev')}</span>
        </button>
        <button class="prow" data-act="resetDemo" style="padding-bottom:2px">
          <span class="tile-icon">${icon('undo')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">恢复演示数据</span><span class="micro">把这台的改动清掉，回到今天早上</span></span>
          <span class="chev">${icon('chev')}</span>
        </button>
        <input type="file" id="restoreFile" accept="application/json,.json" hidden>
      </div>
      <p class="footnote mt-16">备份不含录音与原图（这一版本来也不存）；导出 Markdown 走「换设备」页。</p>`;
    return { head, body };
  }

  function applyPrefs() {
    const ph = $('.phone');
    if (!ph) return;
    ph.dataset.theme = state.prefs.theme === 'night' ? 'night' : 'paper';
    ph.dataset.fs = state.prefs.fs;
  }

  function doBackup() {
    const payload = {
      app: '拾课',
      version: 2,
      at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      demoClock: demoNowMs(),
      course: state.course,
      scene: state.scene,
      clock: state.clock,
      anchors: state.anchors,
      segments: state.segments,
      questions: state.questions,
      checklist: state.checklist.map((c) => ({ id: c.id, state: c.state })),
      cards: state.cards.map((c) => ({ id: c.id, box: c.box, dueMs: c.dueMs, graded: c.graded })),
      todoDone: state.todoDone,
      trash: state.trash,
      lectures: state.lectures,
      prefs: state.prefs,
      network: state.network,
      pendingOps: state.pendingOps,
      ingest: snapshot().ingest,
      knowledge: snapshot().knowledge,
      timetable: readTimetableForBackup(),
      todos: state.todos,
      notes: state.notes,
      log: state.log,
      seenGuide: !!state.seenGuide,
    };
    const json = JSON.stringify(payload, null, 2);
    download('shike-backup.json', json);
    state.backupAt = payload.at;
    const kb = (new TextEncoder().encode(json).length / 1024).toFixed(1);
    render();
    renderOverlay();
    toast('已备份 ' + kb + ' KB');
  }

  /** 恢复前先看一眼：这份文件能不能用、会改什么 —— 不等到合并一半才发现不对 */
  const BACKUP_VERSION = 2;
  const BACKUP_CODE = {
    json: { why: '这个文件不是 JSON —— 多半选错了（比如选成了图片或 PDF）。', hint: '选「我的 → 备份」导出的那个 .json；文件名一般以 shike- 开头。' },
    'not-shike': { why: '这是 JSON，但不是「拾课」的备份。', hint: '换一个文件：导出的备份第一层有 "app": "拾课"。' },
    shape: { why: '文件像备份，但里面的结构对不上（缺清单或卡片）。', hint: '可能只拷了半个文件；重新导出一份再试。' },
    version: { why: '备份来自更新的版本，这一版读不了。', hint: '用同一个版本导出/恢复，或先用旧备份恢复再升级。' },
  };

  function inspectBackup(text) {
    let d = null;
    try {
      d = JSON.parse(String(text || ''));
    } catch {
      return { ok: false, code: 'json', ...BACKUP_CODE.json };
    }
    if (!d || typeof d !== 'object' || d.app !== '拾课') return { ok: false, code: 'not-shike', ...BACKUP_CODE['not-shike'] };
    if (Number(d.version) > BACKUP_VERSION) return { ok: false, code: 'version', ...BACKUP_CODE.version };
    if (!Array.isArray(d.checklist) && !Array.isArray(d.cards)) return { ok: false, code: 'shape', ...BACKUP_CODE.shape };
    const ck = Array.isArray(d.checklist) ? d.checklist : [];
    const cards = Array.isArray(d.cards) ? d.cards : [];
    return {
      ok: true,
      code: 'ok',
      d,
      preview: {
        at: String(d.at || '').slice(0, 16),
        check: ck.length,
        pressed: ck.filter((c) => c.state && c.state !== 'unknown').length,
        cards: cards.length,
        todos: d.todoDone && typeof d.todoDone === 'object' ? Object.keys(d.todoDone).length : 0,
        prefs: !!d.prefs,
        trash: Array.isArray(d.trash) ? d.trash.length : 0,
        lectures: Array.isArray(d.lectures) ? d.lectures.length : 0,
      },
    };
  }

  /** 按 id 合并：只改能对上的条目，文件里没有的保持原样 —— 和「接力」一样，不整库覆盖 */
  function applyBackup(text) {
    const r = inspectBackup(text);
    if (!r.ok) {
      toast(r.why);
      return false;
    }
    const d = r.d;
    const byId = (arr) => new Map((Array.isArray(arr) ? arr : []).map((x) => [x.id, x]));
    const ck = byId(d.checklist);
    state.checklist.forEach((c) => {
      const r = ck.get(c.id);
      if (r && ['unknown', 'pass', 'fail', 'skip'].includes(r.state)) c.state = r.state;
    });
    const cd = byId(d.cards);
    const clockChanged = d.demoClock !== demoNowMs();
    state.cards.forEach((c) => {
      const r = cd.get(c.id);
      if (!r) return;
      if (typeof r.box === 'number' && r.box >= 1 && r.box <= 5) c.box = r.box;
      if (!clockChanged && typeof r.dueMs === 'number') {
        c.dueMs = r.dueMs;
      } else {
        const base = (DEMO.cards || []).find((x) => x.id === c.id);
        if (base) c.dueMs = demoNowMs() + base.dueInMs;
      }
      c.graded = r.graded || null;
    });
    if (d.course && typeof d.course === 'object') state.course = { ...state.course, ...d.course };
    if (d.scene && typeof d.scene === 'object') state.scene = { ...state.scene, ...d.scene };
    if (Array.isArray(d.questions)) state.questions = d.questions.slice();
    if (d.knowledge && typeof d.knowledge === 'object') {
      state.knowledge = {
        filter: ['all', 'photo', 'voice', 'ppt', 'other'].includes(d.knowledge.filter) ? d.knowledge.filter : 'all',
        q: typeof d.knowledge.q === 'string' ? d.knowledge.q : '',
        sort: 'ai',
        course: typeof d.knowledge.course === 'string' ? d.knowledge.course : '',
      };
    }
    if (Array.isArray(d.anchors)) {
      const have = new Set(state.anchors.map((a) => a.id));
      d.anchors.forEach((a) => {
        if (a && a.id && !have.has(a.id) && typeof a.thumb === 'string') state.anchors.push(a);
      });
    }
    if (d.todoDone && typeof d.todoDone === 'object') state.todoDone = d.todoDone;
    if (Array.isArray(d.trash)) state.trash = d.trash;
    if (Array.isArray(d.lectures) && d.lectures.length) {
      state.lectures = d.lectures;
      mergeLectureDigests(state.lectures);
      // 本讲日期始终跟演示现场的 startedAt 走，旧快照里存着的日期不沿用
      state.lectures.forEach((l) => {
        if (l.state === 'live') l.date = weekdayCN(state.scene.startedAt) + ' ' + fmtHHMM(state.scene.startedAt);
      });
    }
    if (d.prefs) state.prefs = Object.assign({}, state.prefs, d.prefs);
    if (d.network && state.networkTiers[d.network]) state.network = d.network;
    if (typeof d.pendingOps === 'number') state.pendingOps = d.pendingOps;
    if (Array.isArray(d.segments)) state.segments = d.segments.map((s) => ({ ...s }));
    if (Array.isArray(d.todos)) state.todos = d.todos.map((td) => ({ ...td }));
    if (d.timetable && typeof d.timetable === 'object') {
      try {
        const restored = Array.isArray(d.timetable)
          ? { app: '拾课课程表', version: 2, semester: null, courses: d.timetable }
          : d.timetable;
        localStorage.setItem(TIMETABLE_STORE, JSON.stringify(restored));
        localStorage.removeItem(TIMETABLE_LEGACY_STORE);
      } catch (e) { /* 课表恢复失败不影响本讲 */ }
    }
    if (Array.isArray(d.notes)) state.notes = d.notes.map((n) => ({ ...n }));
    if (Array.isArray(d.log)) state.log = d.log.map((x) => ({ ...x }));
    if (typeof d.seenGuide === 'boolean') state.seenGuide = d.seenGuide;
    if (d.ingest && typeof d.ingest === 'object') {
      state.ingest = { ...state.ingest, ...d.ingest, points: Array.isArray(d.ingest.points) ? d.ingest.points.map((p) => ({ ...p })) : [], plan: Array.isArray(d.ingest.plan) ? d.ingest.plan.map((p) => ({ ...p })) : [], texts: Array.isArray(d.ingest.texts) ? d.ingest.texts.map((t) => ({ ...t })) : [], real: Array.isArray(d.ingest.real) ? d.ingest.real.map((f, i) => ({ ...f, sourceDocId: typeof f.sourceDocId === 'string' && f.sourceDocId ? f.sourceDocId : 'restored:doc:' + i, blob: null })) : [] };
    }
    state.backupAt = String(d.at || '').slice(0, 16);
    applyPrefs();
    applyClockTier();
    toast('已从备份恢复 · ' + (state.backupAt || '时间未知'));
    return true;
  }

  // ---------------------------------------------------------------- 画框缩放

  function fitPhone() {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    if (vw <= 460) {
      document.documentElement.style.setProperty('--s', '1');
      return;
    }
    const s = Math.min(1, (vw - 40) / 390, (vh - 40) / 844);
    document.documentElement.style.setProperty('--s', String(s.toFixed(4)));
  }

  function tickClock() {
    // 课程内容冻结在演示现场，状态栏也用同一个演示时钟，不再和真实时间混在一起。
    $('#sbTime').textContent = fmtHHMM(demoNowMs());
  }

  // ---------------------------------------------------------------- 启动

  function boot() {
    // 演示时钟固定为 08:49（2026-12-10 08:00 开课 + 46 分钟 + 3 分钟），与课程内容同一口径
    tickClock();
    if (/[?&]reset=1/.test(location.search)) {
      try {
        localStorage.removeItem(STORE);
      } catch (e) {
        /* 隐私模式：本来就没存下 */
      }
      clearTimetableStore();
    }
    loadPrefs();
    loadState(); // 评审 ①：刷新 / 关页 / 第二天再开，都从这儿接上
    applyPrefs();
    applyClockTier();
    fitPhone();
    window.addEventListener('resize', fitPhone);
    window.addEventListener('orientationchange', fitPhone);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        trapFocus(e);
        return;
      }
      if (e.key === 'Enter' && e.target && e.target.id === 'explainInput') {
        const q = String(e.target.value || '').trim();
        if (q) {
          e.preventDefault();
          explainGo(q);
        }
        return;
      }
      if (e.key !== 'Escape') return;
      if (state.overlay) closeOverlay();
      else closeSheet();
    });

    // 出图脚本用 #tab 指定首屏（同文档导航不触发 load，脚本每次带查询参数整页加载）
    const want = (location.hash || '').replace('#', '').split('/')[0];
    if (VIEWS[want]) state.tab = want;

    render();
    // #ingest 直达：链接直接落在导入页，不用先找到入口
    if (want === 'ingest') openOverlay('ingest');
    if (String(location.hash).indexOf('#handoff=') === 0) {
      state.handoffMode = 'import';
      state.handoffIn = String(location.hash).slice(9);
      state.handoffPreview = decodeHandoff(state.handoffIn);
      openOverlay('handoff');
    }
    // 「今天」首屏自带三步用法说明，不再自动弹引导浮层盖住首屏；
    // 引导只在用户主动点「我的 → 第一次用？看 30 秒引导」时出现。
    // 注意：不在这里设置 seenGuide，让用户第一次访问时看到引导页
    // seenGuide 会在用户完成引导或点击"开始复习"等操作后设置
    qaProbe();

    // 给自检脚本留个接口：可以通过 __shike 读状态、切屏，不用去猜 DOM
    window.__shike = {
      state,
      setTab,
      render,
      openSheet,
      openOverlay,
      closeOverlay,
      doBackup,
      applyBackup,
      applyPrefs,
      ingScan,
      ingFinish,
      ingestRealList,
      setPendingPhoto,
      inspectBackup,
      handoffLink,
      decodeHandoff,
      applyHandoff,
      ingRealRun,
      recogProbe: () => window.ShikeRecog.probe(),
      ingestOcr: async (url) => {
        const r = await fetch(url);
        return window.ShikeRecog.ocrBlob(await r.blob(), () => {});
      },
      ingestAsr: async (url) => {
        const r = await fetch(url);
        return window.ShikeRecog.asrBlob(await r.blob(), () => {});
      },
      /** 自检用：直接读一份课件的正文 */
      ingestDoc: async (url, name) => {
        const r = await fetch(url);
        return window.ShikeRecog.docBlob(await r.blob(), name || url.split('/').pop());
      },
      /** 自检用：从同源 URL 造一组 File，走和「选文件」一样的路径 */
      ingestFromUrls: async (urls) => {
        const files = [];
        for (const u of urls) {
          const r = await fetch(u);
          const b = await r.blob();
          files.push(new File([b], u.split('/').pop(), { type: b.type || 'application/octet-stream' }));
        }
        ingRealFiles(files);
        return files.length;
      },
      get(k) {
        return state[k];
      },
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
