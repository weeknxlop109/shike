import fs from 'node:fs';

const f = 'web/js/app.js';
let s = fs.readFileSync(f, 'utf8');
const orig = s;
const fails = [];
function sub(name, from, to) {
  const n = s.split(from).length - 1;
  if (n !== 1) { fails.push(`${name}: found ${n}`); return; }
  s = s.replace(from, to);
}

// 1) 状态字段
sub('init', `    s.handoffDone = false;`, `    s.handoffDone = false;
    s.handoffMode = 'export';
    s.handoffIn = '';
    s.handoffPreview = null;
    s.handoffAt = 0;`);

// 2) 我的页：接力入口文案（真链接、先预检）
sub('mine row', `<button class="listrow" data-act="import">
          <span class="tile-icon">\${icon('book')}</span>
          <span class="grow stack gap-2" style="align-items:flex-start"><span class="body">从另一台设备导入</span><span class="micro">打开时停在原地，不会自动接着播</span></span>
          <span class="chev">\${icon('chev')}</span>
        </button>`, `<button class="listrow" data-act="import">
          <span class="tile-icon">\${icon('book')}</span>
          <span class="grow stack gap-2" style="align-items:flex-start"><span class="body">接力：在另一台设备接着看</span><span class="micro">只带位置、待确认、没送到的改动；先看会变成什么，再接</span></span>
          <span class="chev">\${icon('chev')}</span>
        </button>`);

// 3) 接力函数（解码 / 链接 / 预检 / 应用 / 覆盖层）
const block = `
  // ---------------------------------------------------------------- 接力链接
  // 链接本身就是接力包：#handoff=<base64url(JSON)>，不带音频、不带照片原图。
  // 换来换去的东西只有三样：停在哪、哪几条待确认、哪几条改动没送到。

  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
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
    const m = raw.match(/#handoff=([A-Za-z0-9\\-_]+)/);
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
      return \`<div class="card mt-12 tight-pad" style="border-color:var(--rose)">
        <p class="body">\${esc(r.why)}</p>
        <p class="micro mt-4">\${esc(r.hint)}</p>
        <p class="micro mt-6" style="color:var(--ink-3)">码：\${esc(r.code)}</p>
      </div>\`;
    }
    const p = r.preview;
    const line = r.sameCourse ? '和这一讲是同一讲' : '不是这一讲';
    return \`<div class="card mt-12 tight-pad">
      <p class="eyebrow">接上会变成</p>
      <p class="body mt-4">停在 \${esc(p.at)} · p.\${p.page}</p>
      <p class="micro mt-4">\${line} · 待确认 \${p.open} 件 · 没送到 \${p.pending} 条 · 到期卡 \${p.due} 张</p>
      \${p.next ? \`<p class="micro mt-4">那边写下的下一步：\${esc(p.next)}</p>\` : ''}
      \${p.clock ? \`<p class="micro mt-4">那边的计时置信度：\${esc(p.clock)}</p>\` : ''}
      \${r.sameCourse
        ? \`<div class="row gap-8 mt-12">
            <button class="btn primary" style="flex:1.4" data-act="handoffApply">接上，停在这里</button>
            <button class="btn ghost" style="flex:1" data-act="handoffReset">取消</button>
          </div>\`
        : \`<p class="micro mt-8" style="color:var(--rose)">不同讲不能挪位置：先在课程库切到「\${esc(p.course)}」。</p>\`}
    </div>\`;
  }

  function ovlHandoff() {
    const mode = state.handoffMode || 'export';
    const head = ovlHeadHtml('接力', '只带位置和没送到的，不带录音');
    const link = handoffLink();
    const pack = SK.packHandoff(state, state.nowMs);
    const t = tally();
    const seg = \`<div class="seg mt-8">
      <button data-act="handoffMode" data-k="export" class="\${mode === 'export' ? 'on' : ''}">这边 → 那边</button>
      <button data-act="handoffMode" data-k="import" class="\${mode === 'import' ? 'on' : ''}">那边 → 这边</button>
    </div>\`;
    const ex = \`
      <p class="eyebrow mt-16">要带过去的东西</p>
      <div class="card mt-8 tight-pad">
        <p class="body">停在 \${SK.mmss(state.scene.endMs)} · p.\${state.scene.currentPage}</p>
        <p class="micro mt-4">待确认 \${t.unknown} 件 · 没送到的改动 \${state.pendingOps} 条 · 到期卡 \${SK.dueCards(state, state.nowMs).length} 张</p>
        <p class="micro mt-4">接力包 \${pack.sizeKb.toFixed(1)} KB（不含录音，也不含照片原图）</p>
      </div>
      <p class="eyebrow mt-16">在另一台设备打开这个链接</p>
      <textarea id="handoffText" class="field mt-8" rows="3" readonly style="font-family:ui-monospace,monospace;font-size:11px">\${esc(link)}</textarea>
      <div class="row gap-8 mt-10">
        <button class="btn primary" style="flex:1.4" data-act="copy">复制链接</button>
        <button class="btn ghost" style="flex:1" data-act="handoffDownload">存成 .json</button>
      </div>
      <p class="footnote mt-12">另一台设备打开链接后不会自动挪位置：它先给你看会变成什么，你点「接上」才动。</p>\`;
    const im = \`
      <p class="body mt-16">把另一台设备的接力链接贴到这里，或者选它导出的 .json：</p>
      <textarea id="handoffIn" class="field mt-8" rows="3" placeholder="http://…/#handoff=…" style="font-family:ui-monospace,monospace;font-size:11px">\${esc(state.handoffIn || '')}</textarea>
      <div class="row gap-8 mt-10">
        <button class="btn primary" style="flex:1.4" data-act="handoffRead">读一下</button>
        <button class="btn ghost" style="flex:1" data-act="handoffPick">选 .json</button>
      </div>
      <input type="file" id="handoffFile" accept="application/json,.json,.txt" hidden>
      \${handoffPreviewHtml()}
      <p class="footnote mt-12">读一下不会动任何东西；你确认「接上」才会挪到那边的位置。</p>\`;
    return { head, body: seg + (mode === 'export' ? ex : im) };
  }

`;
sub('insert block', `  // ---------------------------------------------------------------- 换设备`, block + `  // ---------------------------------------------------------------- 换设备`);

// 4) handoff：不再直接下载，先进预检层
sub('handoff act', `    if (act === 'handoff') {
      state.handoffDone = true;
      const pack = SK.packHandoff(state, state.nowMs);
      download('shike-handoff-' + state.course.title + '.json', pack.json);
      render();
      toast('接力包已导出 · ' + pack.sizeKb.toFixed(1) + ' KB');
      return;
    }`, `    if (act === 'handoff') {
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
    }`);

// 5) copy：复制链接而不是裸 JSON
sub('copy act', `    if (act === 'copy') {
      const pack = SK.packHandoff(state, state.nowMs);
      const done = () => toast('接力包已复制 · ' + pack.sizeKb.toFixed(1) + ' KB');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(pack.json).then(done, () => toast('复制失败，请用「导出接力包」'));
      } else {
        toast('这个浏览器不让复制，请用「导出接力包」');
      }
      return;
    }`, `    if (act === 'copy') {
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
    }`);

// 6) 覆盖层注册
sub('views', `      restoreOk: ovlRestoreOk,`, `      handoff: ovlHandoff,
      restoreOk: ovlRestoreOk,`);

// 7) 直达链接：#handoff=…
sub('boot hash', `    if (want === 'ingest') openOverlay('ingest');`, `    if (want === 'ingest') openOverlay('ingest');
    if (String(location.hash).indexOf('#handoff=') === 0) {
      state.handoffMode = 'import';
      state.handoffIn = String(location.hash).slice(9);
      state.handoffPreview = decodeHandoff(state.handoffIn);
      openOverlay('handoff');
    }`);

// 8) .json 文件读进来走同一个预检
sub('change file', `    if (ev.target.id !== 'restoreFile') return;`, `    if (ev.target.id === 'handoffFile') {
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
    if (ev.target.id !== 'restoreFile') return;`);

// 9) 测试接口
sub('expose', `      inspectBackup,`, `      inspectBackup,
      handoffLink,
      decodeHandoff,
      applyHandoff,`);

if (fails.length) {
  console.log('FAILED:', fails.join(' | '));
  process.exit(1);
}
if (s === orig) { console.log('no change'); process.exit(1); }
fs.writeFileSync(f, s);
console.log('patched handoff, bytes', s.length);
