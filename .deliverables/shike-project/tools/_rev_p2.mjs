import fs from 'node:fs';

const f = 'web/js/app.js';
let s = fs.readFileSync(f, 'utf8');
const orig = s;
const fails = [];
function sub(name, from, to) {
  const n = s.split(from).length - 1;
  if (n !== 1) { fails.push(`${name}: ${n}`); return; }
  s = s.replace(from, to);
}

// ---------- ⑦ 追问 + 降级明示 ----------
sub('follow fns', `  function askAnsHtml(a) {`, `  /** 追问：把「下一句能问什么」摆出来，问出去仍然是完整一句话 */
  function askFollowups(a) {
    const out = [];
    const push = (q) => {
      const t = String(q || '').trim();
      if (t && out.indexOf(t) < 0 && t.length >= 6) out.push(t);
    };
    if (a && a.ok) {
      const cite = (a.cites && a.cites[0]) || null;
      if (cite && cite.quote) push('「' + String(cite.quote).slice(0, 12) + '」是在说什么？');
      if (cite && cite.meta) push(cite.meta.replace(/^board\\s*/, '第 ') + ' 那里还讲了什么？');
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
      .map((q) => \`<button class="chip plain" data-act="askSeed" data-q="\${esc(q)}">\${esc(q)}</button>\`)
      .join('');
    return \`<div class="row wrap gap-6 mt-8" data-follow="1"><span class="micro">接着问</span>\${chips}</div>\`;
  }

  function askAnsHtml(a) {`);

sub('follow render', `        (m) => \`<div class="bub">\${esc(m.q)}</div>
        \${askAnsHtml(m.a)}\`,`, `        (m) => \`<div class="bub">\${esc(m.q)}</div>
        \${askAnsHtml(m.a)}\${m.a && !m.a.pending ? askFollowHtml(m.a) : ''}\`,`);

sub('fallback banner', `    const body = \`<div class="askbox">`, `    const down = state.qa.status === 'down';
    const fb = down
      ? \`<div class="card tight-pad mt-12" data-src="fallback">
          <p class="body">AI 服务没连上：下面的回答是拿这一讲的本地材料找的 —— 口径一样，出处一样要能对上原文。</p>
          <p class="micro mt-4">\${esc(state.qa.note || '连不上 ' + (QA.base || '本机服务'))} · 服务起来后点「重试连接」，再问就会用 AI。</p>
          <button class="btn ghost-sm mt-8" data-act="qaRetry">重试连接</button>
        </div>\`
      : '';
    const body = \`\${fb}<div class="askbox">`);

sub('qaRetry', `    if (act === 'askClear') {`, `    if (act === 'qaRetry') {
      state.qa.note = '';
      qaProbe();
      toast('再试一次：连上就用 AI 答');
      return;
    }

    if (act === 'askClear') {`);

// ---------- ⑧ 搜索：相关度 + 高亮 + 按类浏览 ----------
sub('search score', `  function hitHtml(h) {
    return \`<button class="hit" data-act="hit" data-go="\${h.go}"\${h.lec ? \` data-lec="\${h.lec}"\` : ''}>
      <span class="chip plain">\${esc(h.kind)}</span>
      <span class="body" style="font-size:14.5px">\${esc(h.text)}</span>
      <span class="micro">\${esc(h.meta)}</span>
    </button>\`;
  }`, `  /** 相关度：正文里出现几次算几分，元信息命中算半分，条目类型再乘个权重 */
  function searchScore(h, q) {
    if (!q) return 0;
    const text = h.text.toLowerCase();
    let n = 0;
    let at = -1;
    while ((at = text.indexOf(q, at + 1)) >= 0) n += 1;
    if (h.meta.toLowerCase().indexOf(q) >= 0) n += 0.5;
    const w = { 转写: 1, 待确认: 1.2, 记忆卡: 1.1, 待办: 0.9, 疑问: 0.9, 讲次: 0.6 }[h.kind] || 1;
    return n * w;
  }

  /** 高亮：先转义再加 <mark>，关键词里的 < > 也不会变成标签 */
  function markHi(html, q) {
    const key = esc(String(q || '').trim());
    if (!key) return html;
    return html.split(key).join(\`<mark data-hl="1">\${key}</mark>\`);
  }

  function hitHtml(h, q) {
    return \`<button class="hit" data-act="hit" data-go="\${h.go}"\${h.lec ? \` data-lec="\${h.lec}"\` : ''}>
      <span class="chip plain">\${esc(h.kind)}</span>
      <span class="body" style="font-size:14.5px">\${markHi(esc(h.text), q)}</span>
      <span class="micro">\${markHi(esc(h.meta), q)}</span>
    </button>\`;
  }

  /** 空搜索时的「按什么看」：每个类型给个入口，讲次按日期排 */
  function searchBrowseHtml() {
    const all = searchIndex();
    const kinds = ['转写', '待办', '疑问', '记忆卡', '待确认', '讲次'];
    const chips = kinds
      .map((k) => {
        const n = all.filter((h) => h.kind === k).length;
        return \`<button class="chip plain" data-act="qKind" data-k="\${k}">\${k} \${n}</button>\`;
      })
      .join('');
    const recent = state.lectures
      .slice(0, 3)
      .map((l) => \`<button class="listrow" data-act="lecToggle" data-id="\${esc(l.id)}"><span class="body">第 \${l.n} 讲 · \${esc(l.title)}</span><span class="micro">\${esc(l.date)}</span></button>\`)
      .join('');
    return \`<p class="micro mt-12">按类型看</p>
      <div class="row wrap gap-6 mt-6" data-browse="1">\${chips}</div>
      <p class="micro mt-16">按日期看讲次</p>
      <div class="card mt-6 tight-pad">\${recent}</div>\`;
  }`);

sub('search results', `  function searchResultsHtml() {
    const q = state.q.trim().toLowerCase();
    const items = searchIndex().filter((h) => {
      if (state.qKind !== 'all' && h.kind !== state.qKind) return false;
      if (!q) return true;
      return (h.text + ' ' + h.meta).toLowerCase().includes(q);
    });
    if (!q) {
      return \`<p class="empty">输入关键词。这一讲里能搜到 \${searchIndex().length} 条：转写、待办、疑问、记忆卡、待确认、讲次。</p>\` +
        \`<p class="micro">最近 6 条</p>\` + items.slice(0, 6).map(hitHtml).join('');
    }
    if (!items.length) {
      return \`<p class="empty">没找到「\${esc(state.q)}」<br>换个词试试；或清空搜索看全部</p>\`;
    }
    return \`<p class="micro mt-12">\${items.length} 条 · 点一条跳过去</p>\` + items.slice(0, 40).map(hitHtml).join('');
  }`, `  function searchResultsHtml() {
    const q = state.q.trim().toLowerCase();
    const all = searchIndex().filter((h) => state.qKind === 'all' || h.kind === state.qKind);
    if (!q) {
      return \`<p class="empty">输入关键词。这一讲里能搜到 \${all.length} 条：转写、待办、疑问、记忆卡、待确认、讲次。</p>\` +
        \`<p class="micro">最近 6 条</p>\` +
        all.slice(0, 6).map((h) => hitHtml(h, '')).join('') +
        searchBrowseHtml();
    }
    const items = all
      .map((h) => ({ h, s: searchScore(h, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.h.text.length - b.h.text.length)
      .map((x) => x.h);
    if (!items.length) {
      return \`<p class="empty">没找到「\${esc(state.q)}」<br>换个词试试；或清空搜索看全部</p>\` + searchBrowseHtml();
    }
    return \`<p class="micro mt-12">\${items.length} 条 · 按相关度 · 点一条跳过去</p>\` +
      items.slice(0, 40).map((h) => hitHtml(h, q)).join('');
  }`);

// ---------- ⑨ 置信度文字标签 / ⑩ 分段展开 ----------
sub('rail band + chunk', `    const rows = segs
      .map((s, i) => {`, `    const cap = state.railShown || 8;
    const shown = segs.length > cap ? segs.slice(0, cap) : segs;
    const rows = shown
      .map((s, i) => {`);

sub('rail band label', `              : '这一段的照片没对上页') + (weakSeg ? ' · 这段没听清' : '');`, `              : '这一段的照片没对上页') +
          (SK.band(s.conf) === 'low' ? ' · 低可信，这段没听清' : SK.band(s.conf) === 'mid' ? ' · 中可信' : '');`);

sub('rail more', `    return head + rows + \`<p class="footnote mt-20">照片拍到 \${sc.covered} / \${sc.pageCount} 页。缺的那几页没有板书可看，问这一讲时只用文字。</p>\`;`, `    const more =
      segs.length > shown.length
        ? \`<button class="btn ghost mt-16" data-act="railMore">再展开 \${Math.min(8, segs.length - shown.length)} 段（还剩 \${segs.length - shown.length} 段）</button>\`
        : '';
    return head + rows + more + \`<p class="footnote mt-20">照片拍到 \${sc.covered} / \${sc.pageCount} 页。缺的那几页没有板书可看，问这一讲时只用文字。</p>\`;`);

sub('railShown init', `    s.handoffDone = false;`, `    s.railShown = 8;
    s.handoffDone = false;`);

sub('railMore act', `    if (act === 'openGuide') {`, `    if (act === 'railMore') {
      state.railShown = (state.railShown || 8) + 8;
      render();
      return;
    }

    if (act === 'openGuide') {`);

// 时间轴只在「展开更多」时截断，换屏不重置
sub('rail reset tab', `    state.tab = k;`, `    state.tab = k;
    if (k !== 'timeline') state.railShown = 8;`);

if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
if (s === orig) { console.log('no change'); process.exit(1); }
fs.writeFileSync(f, s);
console.log('patched 7-10, bytes', s.length);
