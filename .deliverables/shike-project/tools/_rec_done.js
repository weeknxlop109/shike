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
    return `
      <p class="micro mt-8">AI 导入 · 本机识别 · ${esc(state.ingest.at || '刚刚')}</p>
      <h2 class="display" style="font-size:26px">认出 ${chars} 字，${pts.length} 处能对上出处</h2>
      <p class="body mt-6" style="color:var(--ink-2)">${okN} 份材料读出了文字${
        okN < list.length ? '，' + (list.length - okN) + ' 份读不了（下面写了为什么）' : ''
      }。只按行/句切，没有改写，也没有编重点。</p>
      ${books}
      <p class="eyebrow mt-20">能用的重点 · ${pts.length} 处</p>
      <div class="card mt-8 tight-pad">${
        ptsRows || '<p class="body">这次没认出字：照片太糊或太暗，换一张、或把镜头放正再拍。</p>'
      }</div>
      <p class="eyebrow mt-20">排给你</p>
      <div class="card mt-8 tight-pad">${planRows}</div>
      <div class="row gap-8 mt-16">
        <button class="btn primary" style="flex:1.4" data-act="ingAccept">${state.ingest.saved ? '再看一遍今天' : '收下，去今天'}</button>
        <button class="btn ghost" style="flex:1" data-act="ingPick">换一批</button>
      </div>
      <p class="footnote mt-16">都在本机算的：照片、录音没上传；识别出的文字也只留在这台设备上。</p>`;
  }

