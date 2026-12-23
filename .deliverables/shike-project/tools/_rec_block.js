  /** 真实文件的识别：OCR 认字、ASR 听写。都是本机 WASM，文件不出设备 */
  const ING_STEPS_REC = [
    { t: '认字', d: '照片走 OCR（中文 + 英文）；只认字，不猜意思' },
    { t: '听写', d: '录音走语音识别，标「机器转写」，错字你自己勾' },
    { t: '记下来', d: '按出处列：哪张照片第几行、哪段录音第几句' },
  ];

  function recLabel(f) {
    const r = f.rec || { s: 'wait' };
    if (r.s === 'run') return f.kind === 'voice' ? (r.partial ? '在听：' + r.partial.slice(-16) : '在听…') : '在认字…';
    if (r.s === 'done') return (f.kind === 'voice' ? '听写 ' : '认字 ') + r.n + ' 字' + (r.ms ? ' · ' + (r.ms / 1000).toFixed(1) + ' 秒' : '') + (r.conf ? ' · 把握 ' + r.conf + '%' : '');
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
      const parts = t.text
        .split(voice ? /[。！？!?\n]/ : /\n/)
        .map((x) => x.trim())
        .filter((x) => x.replace(/\s/g, '').length >= 4);
      parts.slice(0, 8).forEach((text, i) => {
        out.push({ src: voice ? '语音' : '照片', at: (voice ? '录音 · 第 ' : '照片 · 第 ') + (i + 1) + (voice ? ' 句' : ' 行'), text });
      });
    });
    return out.slice(0, 24);
  }

  function ingPlanFrom(pts) {
    const first = pts[0] ? pts[0].text.slice(0, 14) : '';
    return [
      {
        at: '现在',
        text: pts.length ? `把认出来的 ${pts.length} 处过一遍（从「${first}…」开始）` : '还没认出能用的重点',
        to: 'timeline',
      },
      { at: '明早 8:00', text: '回看照片里认出的那几行，错字顺手改掉', to: 'ingest' },
    ];
  }

  async function ingRealRun() {
    const list = state.ingest.real || [];
    const recog = window.ShikeRecog;
    state.ingest.phase = 'rec';
    state.ingest.step = 0;
    state.ingest.points = [];
    state.ingest.texts = [];
    state.ingest.plan = [];
    state.ingest.saved = false;
    if (!state.ingest.at) state.ingest.at = '刚刚';
    list.forEach((f) => {
      f.rec = { s: 'wait' };
    });
    if (state.overlay !== 'ingest') openOverlay('ingest');
    else renderOverlay();
    const p = recog
      ? await recog.probe()
      : { ocr: false, asr: false, why: { ocr: '识别层没加载（js/recog.js）', asr: '识别层没加载（js/recog.js）' } };
    const texts = [];
    for (const f of list) {
      if (f.kind === 'photo') {
        if (!p.ocr) {
          f.rec = { s: 'fail', why: p.why.ocr };
          renderOverlay();
          continue;
        }
        f.rec = { s: 'run' };
        renderOverlay();
        try {
          const r = await recog.ocrBlob(f.blob || f.thumb, () => {});
          f.rec = { s: 'done', n: r.text.replace(/\s/g, '').length, ms: r.ms, conf: r.conf, text: r.text };
          if (r.text) texts.push({ kind: '照片文字', name: f.name, text: r.text, engine: r.engine });
        } catch (e) {
          f.rec = { s: 'fail', why: (e && e.message) || '认出错了' };
        }
      } else if (f.kind === 'voice') {
        if (!p.asr) {
          f.rec = { s: 'fail', why: p.why.asr };
          renderOverlay();
          continue;
        }
        f.rec = { s: 'run', partial: '' };
        renderOverlay();
        try {
          const r = await recog.asrBlob(f.blob, (part) => {
            f.rec.partial = part;
          });
          f.rec = { s: 'done', n: r.text.replace(/\s/g, '').length, ms: r.ms, text: r.text };
          if (r.text) texts.push({ kind: '录音转写', name: f.name, text: r.text, engine: r.engine });
        } catch (e) {
          f.rec = { s: 'fail', why: (e && e.message) || '听写出错' };
        }
      } else {
        f.rec = { s: 'skip', why: '这一版读不了 PPT / PDF 的文字（没有解析器）' };
      }
      renderOverlay();
    }
    state.ingest.texts = texts;
    state.ingest.points = pointsFromTexts(texts);
    state.ingest.plan = ingPlanFrom(state.ingest.points);
    state.ingest.phase = 'done';
    renderOverlay();
    render();
  }

