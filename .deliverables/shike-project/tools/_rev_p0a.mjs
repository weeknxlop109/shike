import fs from 'node:fs';

const FILE = 'web/js/app.js';
let src = fs.readFileSync(FILE, 'utf8');
let n = 0;

function rep(from, to, label) {
  const i = src.indexOf(from);
  if (i < 0) throw new Error('anchor not found: ' + label);
  if (src.indexOf(from, i + 1) >= 0) throw new Error('anchor not unique: ' + label);
  src = src.slice(0, i) + to + src.slice(i + from.length);
  n++;
  console.log('patched', label);
}

/* 1. 头部说明：状态不再只在内存 */
rep(
  ` * 规则：所有阈值/档位/文案口径都来自 js/core.js（SK.*），这里只负责画和点。
 * 状态是内存里的一份 demo（刷新即回到初始），因为这一版要证明的是版式与交互，
 * 不是持久化 —— 持久化在安卓端由 Room 负责。`,
  ` * 规则：所有阈值/档位/文案口径都来自 js/core.js（SK.*），这里只负责画和点。
 * 状态先在本机浏览器（localStorage）存一份：刷新、关页、第二天再开都还在，
 * 不上传、不带录音原图（照片只留缩略图）。地址后加 ?reset=1 可回到演示初态。`,
  'header',
);

/* 2. initState 新字段 */
rep(
  `    s.prefs = { theme: 'paper', fs: 'md', sound: true };
    s.backupAt = null;
    return s;`,
  `    s.prefs = { theme: 'paper', fs: 'md', sound: true };
    s.backupAt = null;

    // —— 本机保存 / 首次引导 / 真实随手记（见 docs/review-response.md ①②③）
    s.seenGuide = false;
    s.guideStep = 0;
    s.savedAt = null;
    s.storeBroken = false;
    s.notes = []; // 课上随手记的录音：{id, atMs, sec, peaks, text}
    s.timelineLimit = 8; // 时间轴先画 8 段，按「再看几段」再加
    s.checkLimit = 20; // 待确认先画 20 条
    s.askHistory = []; // 上一轮问答（追问时只带最近 2 轮）
    return s;`,
  'initState',
);

/* 3. 持久化函数：插在 state 初始化之后 */
rep(
  `  const tally = () => SK.tally(state.checklist);
  const due = () => SK.dueCards(state.cards, state.nowMs);`,
  `  const tally = () => SK.tally(state.checklist);
  const due = () => SK.dueCards(state.cards, state.nowMs);

  /* ── 本机保存（评审 ①：刷新即失忆）─────────────────────────────
     只存「用户动过的东西」：待确认状态、复习盒与到期、待办勾选、删掉
     的条目、每次决策、讲次表、随手记的录音、拍下的缩略图、偏好。
     不存录音原声与原始照片 —— 和安卓端一样，那些不进这个包。 */
  const STORE = 'shike.web.v1';

  function snapshot() {
    return {
      v: 1,
      at: Date.now(),
      checklist: state.checklist.map((c) => ({ id: c.id, state: c.state })),
      log: state.log.slice(-40),
      cards: state.cards.map((c) => ({ id: c.id, box: c.box, dueMs: c.dueMs, graded: c.graded })),
      todoDone: state.todoDone,
      trash: state.trash,
      prefs: state.prefs,
      network: state.network,
      pendingOps: state.pendingOps,
      lectures: state.lectures,
      notes: state.notes.slice(-30),
      anchors: state.anchors.filter((a) => a.thumb).map((a) => ({ id: a.id, tMs: a.tMs, page: a.page, src: a.src, thumb: a.thumb })),
      ingest: { saved: !!state.ingest.saved },
      seenGuide: !!state.seenGuide,
      backupAt: state.backupAt,
    };
  }

  let saveTimer = 0;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 180);
  }

  function saveState() {
    try {
      localStorage.setItem(STORE, JSON.stringify(snapshot()));
      state.savedAt = Date.now();
      state.storeBroken = false;
    } catch (e) {
      state.storeBroken = true; // 隐私模式 / 配额满：不吵，设置页写一句
    }
  }

  function loadState() {
    let d;
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return false;
      d = JSON.parse(raw);
    } catch (e) {
      return false;
    }
    if (!d || d.v !== 1) return false;
    const byId = (arr) => new Map((Array.isArray(arr) ? arr : []).map((x) => [x.id, x]));
    const ck = byId(d.checklist);
    state.checklist.forEach((c) => {
      const r = ck.get(c.id);
      if (r && ['unknown', 'pass', 'fail', 'skip'].includes(r.state)) c.state = r.state;
    });
    if (Array.isArray(d.log)) state.log = d.log.slice(-40);
    const cd = byId(d.cards);
    state.cards.forEach((c) => {
      const r = cd.get(c.id);
      if (!r) return;
      if (typeof r.box === 'number' && r.box >= 1 && r.box <= 5) c.box = r.box;
      if (typeof r.dueMs === 'number') c.dueMs = r.dueMs;
      c.graded = r.graded || null;
    });
    if (d.todoDone && typeof d.todoDone === 'object') state.todoDone = d.todoDone;
    if (Array.isArray(d.trash)) state.trash = d.trash;
    if (d.prefs) state.prefs = Object.assign({}, state.prefs, d.prefs);
    if (d.network && state.networkTiers[d.network]) state.network = d.network;
    if (typeof d.pendingOps === 'number') state.pendingOps = d.pendingOps;
    if (Array.isArray(d.lectures) && d.lectures.length) state.lectures = d.lectures;
    if (Array.isArray(d.notes)) state.notes = d.notes.slice(-30);
    if (Array.isArray(d.anchors)) {
      const have = new Set(state.anchors.map((a) => a.id));
      d.anchors.forEach((a) => {
        if (a && a.id && !have.has(a.id) && typeof a.thumb === 'string') state.anchors.push(a);
      });
    }
    if (d.ingest && d.ingest.saved) state.ingest.saved = true;
    if (typeof d.seenGuide === 'boolean') state.seenGuide = d.seenGuide;
    if (d.backupAt) state.backupAt = d.backupAt;
    state.savedAt = Number(d.at) || Date.now();
    return true;
  }`,
  'persist-core',
);

/* 4. render 末尾存一次 */
rep(
  `    if (state.overlay) renderOverlay();
  }

  // ---------------------------------------------------------------- toast / sheet`,
  `    if (state.overlay) renderOverlay();
    saveSoon();
  }

  // ---------------------------------------------------------------- toast / sheet`,
  'render-save',
);

/* 5. boot：?reset=1、读盘、首次引导 */
rep(
  `    loadPrefs();
    applyPrefs();`,
  `    if (/[?&]reset=1/.test(location.search)) {
      try {
        localStorage.removeItem(STORE);
      } catch (e) {
        /* 隐私模式：本来就没存下 */
      }
    }
    loadPrefs();
    loadState(); // 评审 ①：刷新 / 关页 / 第二天再开，都从这儿接上
    applyPrefs();`,
  'boot-load',
);

rep(
  `    // #ingest 直达：链接直接落在导入页，不用先找到入口
    if (want === 'ingest') openOverlay('ingest');
    qaProbe();`,
  `    // #ingest 直达：链接直接落在导入页，不用先找到入口
    if (want === 'ingest') openOverlay('ingest');
    // 评审 ②：第一次打开（不带 # 的裸链接）先讲 30 秒；带 # 的直达链接不拦路
    if (!state.seenGuide && !location.hash && !state.overlay) guideStart();
    qaProbe();`,
  'boot-guide',
);

/* 6. views 映射加 guide */
rep(
  `const views = { search: ovlSearch, library: ovlLibrary, reports: ovlReports, trash: ovlTrash, ask: ovlAsk, settings: ovlSettings, how: ovlHow, ingest: ovlIngest };`,
  `const views = {
      search: ovlSearch,
      library: ovlLibrary,
      reports: ovlReports,
      trash: ovlTrash,
      ask: ovlAsk,
      settings: ovlSettings,
      how: ovlHow,
      ingest: ovlIngest,
      guide: ovlGuide,
    };`,
  'views-guide',
);

/* 7. 引导：内容 + 渲染 + 步进；插在 ovlHow 之后 */
rep(
  `  // ---------------------------------------------------------------- AI 导入：边录边划重点 + 自动排计划`,
  `  // ---------------------------------------------------------------- 首次引导（评审 ②）

  const GUIDE = [
    {
      t: '先看「今天」',
      b: '一屏只回答一个问题。今天只说一件事：接着 p.13 往下看；做完打个勾，页面就往下走。',
      tip: '右下角圆钮：上课时随手记一句 / 拍板书 / 丢问号。',
    },
    {
      t: '「时间轴」是当时的板书',
      b: '每段都指回页或秒。没听清的段标「低可信」，问 AI 时只用文字，不编。',
      tip: '段首那个小时刻，就是这段开始讲的时刻。',
    },
    {
      t: '「待确认」只让你点一下',
      b: '课上没记全的地方，点「知道了 / 改到别处 / 删掉」。删掉的 30 天内能从垃圾箱恢复。',
      tip: '处理完，这一讲的笔记就完整了。',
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
    const dots = GUIDE.map((_, k) => \`<i class="\${k === i ? 'on' : ''}"></i>\`).join('');
    const head = ovlHeadHtml('第一次用', \`\${i + 1} / \${GUIDE.length} 步 · 30 秒看完\`, '<button class="btn ghost-sm" data-act="guideSkip">跳过</button>');
    const body = \`
      <div class="card mt-8">
        <p class="eyebrow">第 \${i + 1} 步</p>
        <h2 class="title mt-6" style="font-size:22px">\${esc(g.t)}</h2>
        <p class="body mt-8">\${esc(g.b)}</p>
        <p class="micro mt-10">\${esc(g.tip)}</p>
      </div>
      <div class="guide-dots mt-16">\${dots}</div>
      <div class="row gap-8 mt-16">
        <button class="btn ghost" style="flex:1" data-act="guideBack" \${i ? '' : 'disabled'}>上一步</button>
        <button class="btn primary" style="flex:1.4" data-act="guideNext">\${i + 1 < GUIDE.length ? '下一步' : '开始用'}</button>
      </div>
      <p class="footnote mt-16">随时在「我的 → 第一次用？看 30 秒引导」里重看。</p>\`;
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

  // ---------------------------------------------------------------- AI 导入：边录边划重点 + 自动排计划`,
  'guide',
);

/* 8. 交互：引导四键 */
rep(
  `    if (act === 'newClass') {`,
  `    if (act === 'openGuide') {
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

    if (act === 'newClass') {`,
  'dispatch-guide',
);

/* 9. 重置演示：把本机那份也清掉 */
rep(
  `      state = initState();
      try {
        localStorage.removeItem('shike.prefs');
      } catch (e) {
        /* 隐私模式：没有存过就不用清 */
      }`,
  `      state = initState();
      try {
        localStorage.removeItem('shike.prefs');
        localStorage.removeItem(STORE);
      } catch (e) {
        /* 隐私模式：没有存过就不用清 */
      }`,
  'reset-store',
);

/* 10. 今天：全做完时的空状态 */
rep(
  `      <div class="section-head mt-20">
        <p class="eyebrow">今天要做的 · \${state.todos.length - doneCount} 件</p>
      </div>
      <div class="card mt-8 tight-pad">\${todoHtml}</div>`,
  `      <div class="section-head mt-20">
        <p class="eyebrow">今天要做的 · \${state.todos.length - doneCount} 件</p>
      </div>
      \${
        doneCount === state.todos.length
          ? \`<div class="card dashed mt-8">
               <p class="body">今天的都做完了。</p>
               <p class="micro mt-4">\${due().length ? '还有 ' + due().length + ' 张卡到期，现在过一遍正好。' : '没有到期的卡；可以合上手机，明天再来。'}</p>
               <div class="row gap-8 mt-10">
                 <button class="btn ghost-sm" data-act="go" data-go="review">去复习</button>
                 <button class="btn ghost-sm" data-act="go" data-go="timeline">回看时间轴</button>
               </div>
             </div>\`
          : \`<div class="card mt-8 tight-pad">\${todoHtml}</div>\`
      }`,
  'today-empty',
);

/* 11. 时间轴：还没录到东西 */
rep(
  `  function viewTimeline() {
    const sc = state.scene;
    const segs = state.segments;
    const weak = segs.filter((s) => SK.band(s.conf) !== 'high').length;`,
  `  function viewTimeline() {
    const sc = state.scene;
    const segs = state.segments;
    if (!segs.length) {
      return \`<p class="eyebrow">时间轴</p>
        <h1 class="display">\${esc(state.course.title)}</h1>
        <div class="card dashed mt-16">
          <p class="body">这一讲还没有转写。</p>
          <p class="micro mt-4">录音开始后，每段都会出现在这里；拍的照片会钉在当时的页上。</p>
          <button class="btn primary mt-12" data-act="insert">记一条，开始听</button>
        </div>\`;
    }
    const weak = segs.filter((s) => SK.band(s.conf) !== 'high').length;`,
  'timeline-empty',
);

/* 12. 待确认：全处理完 / 这一类为空 */
rep(
  `      (items.length ? '' : '<div class="card dashed mt-16"><p class="meta">这一类没有待确认项。换一个筛选看看。</p></div>') +`,
  `      (items.length
        ? ''
        : t.unknown === 0
          ? \`<div class="card dashed mt-16">
               <p class="body">这一讲的待确认都处理完了。</p>
               <p class="micro mt-4">\${due().length ? '接下来：把今天到期的 ' + due().length + ' 张卡过一遍。' : '去时间轴看看还有什么没听的。'}</p>
               <div class="row gap-8 mt-10">
                 <button class="btn ghost-sm" data-act="go" data-go="review">去复习</button>
                 <button class="btn ghost-sm" data-act="go" data-go="timeline">去时间轴</button>
               </div>
             </div>\`
          : '<div class="card dashed mt-16"><p class="body">这一类没有待确认项。</p><p class="micro mt-4">换一个筛选，或者点「看全部」。</p><button class="btn ghost-sm mt-10" data-act="filter" data-k="all">看全部</button></div>') +`,
  'check-empty',
);

/* 13. 复习：没有到期时给去处 */
rep(
  `    let cardHtml = \`<div class="card dashed mt-16"><p class="body">今天的卡都还完啦。</p><p class="micro mt-4">下一张 \${SK.until(
      Math.min.apply(null, state.cards.map((c) => c.dueMs)),
      state.nowMs,
    )}。</p></div>\`;`,
  `    let cardHtml = \`<div class="card dashed mt-16">
      <p class="body">今天的卡都还完啦。</p>
      <p class="micro mt-4">下一张 \${SK.until(Math.min.apply(null, state.cards.map((c) => c.dueMs)), state.nowMs)}。</p>
      <div class="row gap-8 mt-10">
        <button class="btn ghost-sm" data-act="go" data-go="timeline">回看时间轴</button>
        <button class="btn ghost-sm" data-act="go" data-go="today">回今天</button>
      </div>
    </div>\`;`,
  'review-empty',
);

/* 14. 我的：引导入口 + 本机保存说明 */
rep(
  `        <button class="listrow" data-act="ovl" data-o="how">`,
  `        <button class="listrow" data-act="openGuide">
          <span class="tile-icon amber">\${icon('question')}</span>
          <span class="grow stack gap-2" style="align-items:flex-start"><span class="body">第一次用？看 30 秒引导</span><span class="micro">四步：今天 / 时间轴 / 待确认 / 复习</span></span>
          <span class="chev">\${icon('chev')}</span>
        </button>
        <button class="listrow" data-act="ovl" data-o="how">`,
  'mine-guide',
);

rep(
  `      <p class="footnote mt-16">录音和照片都在本机，不会传出去。只有你按「导出」，才会生成那个小包。</p>\`;`,
  `      <p class="footnote mt-16">录音和照片都在本机，不会传出去。只有你按「导出」，才会生成那个小包。</p>
      <p class="footnote mt-8">本机保存：\${state.storeBroken ? '关（这个浏览器不让写，关掉无痕模式再试）' : '开 · 刷新不丢'}\${state.savedAt ? ' · 上次 ' + hhmm(state.savedAt) : ''}</p>\`;`,
  'mine-foot',
);

/* 15. hhmm 小工具 */
rep(
  `  function chip(text, kind) {`,
  `  const hhmm = (ms) => {
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };

  function chip(text, kind) {`,
  'hhmm',
);

/* 16. 设置：本机保存 + 演示范围两句 */
rep(
  `      <p class="eyebrow mt-20">备份与恢复</p>`,
  `      <p class="eyebrow mt-20">本机保存</p>
      <div class="card mt-8 tight-pad">
        <div class="prow">
          <span class="tile-icon \${state.storeBroken ? '' : 'ok'}">\${icon(state.storeBroken ? 'question' : 'check-sm')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">刷新不丢：\${state.storeBroken ? '关' : '开'}</span><span class="micro">\${state.storeBroken ? '无痕/隐私模式写不进本地；换成普通窗口就能保存。' : '待确认、复习打分、待办勾选、随手记的录音、偏好都存在这台浏览器' + (state.savedAt ? ' · 上次 ' + hhmm(state.savedAt) : '')}</span></span>
        </div>
        <button class="prow" data-act="wipeStore" style="padding-bottom:2px">
          <span class="tile-icon">\${icon('trash')}</span>
          <span class="grow stack gap-4"><span class="title" style="font-size:15px">清掉本机保存</span><span class="micro">下一条打开回到演示初态（备份文件不受影响）</span></span>
          <span class="chev">\${icon('chev')}</span>
        </button>
      </div>
      <p class="eyebrow mt-20">备份与恢复</p>`,
  'settings-store',
);

rep(
  `    if (act === 'pickRestore') {`,
  `    if (act === 'wipeStore') {
      try {
        localStorage.removeItem(STORE);
      } catch (e) {
        /* 没存过 */
      }
      closeOverlay();
      state = initState();
      loadPrefs();
      applyPrefs();
      applyClockTier();
      render();
      toast('本机保存已清空：回到演示初态');
      return;
    }

    if (act === 'pickRestore') {`,
  'wipe-store',
);

fs.writeFileSync(FILE, src);
console.log('done,', n, 'patches');
