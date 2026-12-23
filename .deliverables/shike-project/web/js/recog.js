/* 拾课 · 本地识别层（OCR / ASR）
 *
 * 规则与产品一致：**在本机算，不上传**。
 *   OCR = Tesseract（chi_sim + eng，WASM，模型在 web/vendor/ocr）
 *   ASR = Vosk（small-cn，WASM，模型在 web/vendor/asr/model.tar.gz）
 * 两者都是「能跑就跑，跑不了就说清楚」，绝不拿别的内容假装读出来了。
 *
 * 对外的门面只有四个：
 *   ShikeRecog.probe()             → { ocr: bool, asr: bool, why: {...} }
 *   ShikeRecog.ocrBlob(blob, cb)   → { text, lines[], conf, ms, engine }
 *   ShikeRecog.asrBlob(blob, cb)   → { text, ms, engine }
 *   ShikeRecog.docBlob(blob, name) → { text, pages[], ms, engine }（.pptx / .docx 的正文）
 *   ShikeRecog.warm()              → 预加载（可选）
 */
(function () {
  'use strict';

  const OCR_DIR = '/vendor/ocr';
  const ASR_DIR = '/vendor/asr';
  const s = { ocrWorker: null, ocrLoading: null, asrModel: null, asrLoading: null, probed: null };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const el = document.createElement('script');
      el.src = src;
      el.onload = () => resolve();
      el.onerror = () => reject(new Error('加载失败：' + src));
      document.head.appendChild(el);
    });
  }

  async function head(url) {
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      return r.ok;
    } catch {
      return false;
    }
  }

  async function probe() {
    if (s.probed) return s.probed;
    const [tess, worker, chi, eng, vosk, model] = await Promise.all([
      head(OCR_DIR + '/tesseract.min.js'),
      head(OCR_DIR + '/worker.min.js'),
      head(OCR_DIR + '/chi_sim.traineddata.gz'),
      head(OCR_DIR + '/eng.traineddata.gz'),
      head(ASR_DIR + '/vosk.js'),
      head(ASR_DIR + '/model.tar.gz'),
    ]);
    s.probed = {
      ocr: tess && worker && chi && eng,
      asr: vosk && model,
      why: {
        ocr: tess && worker && chi && eng ? '' : '识别组件没装全（web/vendor/ocr 缺文件）',
        asr: vosk && model ? '' : '语音识别组件没装（web/vendor/asr 缺文件）',
      },
    };
    return s.probed;
  }

  // ---------------- OCR ----------------

  /** 灰度 + Otsu 二值化 + 放大到合适宽度：板书照片常偏暗、有透视，这一步比换模型管用 */
  function prepare(src, maxW) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(2, Math.max(0.4, (maxW || 1400) / Math.max(1, img.width)));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, w, h);
        const data = g.getImageData(0, 0, w, h);
        const px = data.data;
        const hist = new Array(256).fill(0);
        for (let i = 0; i < px.length; i += 4) {
          const v = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
          px[i] = px[i + 1] = px[i + 2] = v;
          hist[v] += 1;
        }
        // Otsu
        const total = (px.length / 4) | 0;
        let sum = 0;
        for (let v = 0; v < 256; v += 1) sum += v * hist[v];
        let sumB = 0;
        let wB = 0;
        let best = 127;
        let bestVar = -1;
        for (let v = 0; v < 256; v += 1) {
          wB += hist[v];
          if (!wB) continue;
          const wF = total - wB;
          if (!wF) break;
          sumB += v * hist[v];
          const mB = sumB / wB;
          const mF = (sum - sumB) / wF;
          const between = wB * wF * (mB - mF) * (mB - mF);
          if (between > bestVar) {
            bestVar = between;
            best = v;
          }
        }
        // 板书是深字浅底：低于阈值压黑，高于阈值拉白，中间线保留一点灰
        const t = Math.min(220, Math.max(60, best));
        for (let i = 0; i < px.length; i += 4) {
          const v = px[i];
          const out = v < t ? Math.max(0, v - 40) : Math.min(255, v + 40);
          px[i] = px[i + 1] = px[i + 2] = out;
        }
        g.putImageData(data, 0, 0);
        resolve({ dataUrl: cv.toDataURL('image/png'), w, h });
      };
      img.onerror = () => reject(new Error('这张图打不开'));
      img.src = src;
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onload = () => resolve(String(rd.result));
      rd.onerror = () => reject(new Error('文件读不出来'));
      rd.readAsDataURL(blob);
    });
  }

  async function ensureOcr(onLog) {
    if (s.ocrWorker) return s.ocrWorker;
    if (s.ocrLoading) return s.ocrLoading;
    s.ocrLoading = (async () => {
      await loadScript(OCR_DIR + '/tesseract.min.js');
      if (!window.Tesseract) throw new Error('OCR 组件没加载起来');
      const w = await window.Tesseract.createWorker(['chi_sim', 'eng'], 1, {
        workerPath: OCR_DIR + '/worker.min.js',
        corePath: OCR_DIR,
        langPath: OCR_DIR,
        workerBlobURL: false,
        logger: (m) => {
          if (onLog && m && (m.status === 'recognizing text' || m.progress > 0.999)) onLog(m);
        },
      });
      s.ocrWorker = w;
      return w;
    })();
    return s.ocrLoading;
  }

  function tidy(text) {
    return String(text || '')
      .replace(/\r/g, '')
      // 中文之间 Tesseract 会塞空格：「三 个 条 件」→「三个条件」；拉丁字母/数字之间的不动
      .replace(/([\u4e00-\u9fa5])[ \t]+(?=[\u4e00-\u9fa5])/g, '$1')
      .replace(/([\u4e00-\u9fa5])[ \t]+(?=[，。、；：！？）】」』])/g, '$1')
      .replace(/([，。、；：！？（【「『])[ \t]+(?=[\u4e00-\u9fa5])/g, '$1')
      .split('\n')
      .map((l) => l.replace(/[ \t]{2,}/g, ' ').trim())
      .filter((l) => l && !/^[\s.·—–\-_"'|]+$/.test(l))
      .join('\n')
      .trim();
  }

  async function ocrBlob(blob, onLog) {
    const p = await probe();
    if (!p.ocr) throw new Error(p.why.ocr || 'OCR 组件不可用');
    const t0 = Date.now();
    const worker = await ensureOcr(onLog);
    const src = await blobToDataUrl(blob);
    const prep = await prepare(src, 1400);
    if (onLog) onLog({ status: 'loading language traineddata', progress: 0.2 });
    const res = await worker.recognize(prep.dataUrl);
    const text = tidy(res.data && res.data.text);
    return {
      text,
      lines: text ? text.split('\n').map((t) => t.trim()).filter(Boolean) : [],
      conf: Math.round((res.data && res.data.confidence) || 0),
      ms: Date.now() - t0,
      engine: 'tesseract·chi_sim+eng',
    };
  }

  // ---------------- ASR ----------------

  async function ensureAsr() {
    if (s.asrModel) return s.asrModel;
    if (s.asrLoading) return s.asrLoading;
    s.asrLoading = (async () => {
      await loadScript(ASR_DIR + '/vosk.js');
      if (!window.Vosk) throw new Error('语音识别组件没加载起来');
      s.asrModel = await window.Vosk.createModel(ASR_DIR + '/model.tar.gz');
      return s.asrModel;
    })();
    return s.asrLoading;
  }

  /** 任意采样率 → 16k 单声道 Float32 */
  async function to16k(blob) {
    const ab = await blob.arrayBuffer();
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    let buf;
    try {
      buf = await ctx.decodeAudioData(ab.slice(0));
    } finally {
      if (ctx.close) ctx.close();
    }
    const rate = 16000;
    const len = Math.max(1, Math.ceil(buf.duration * rate));
    const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const off = new Off(1, len, rate);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start(0);
    const out = await off.startRendering();
    return out;
  }

  async function asrBlob(blob, onPartial) {
    const p = await probe();
    if (!p.asr) throw new Error(p.why.asr || '语音识别组件不可用');
    const t0 = Date.now();
    const model = await ensureAsr();
    const audio = await to16k(blob);
    const rec = new model.KaldiRecognizer(16000);
    const finals = [];
    rec.on('result', (m) => {
      const t = m && m.result && m.result.text;
      if (t) finals.push(t);
    });
    rec.on('partialresult', (m) => {
      const p = ((m && m.result && m.result.partial) || '').trim();
      if (p) window.__lastPartial = p;
      if (onPartial && p) onPartial(p);
    });
    const data = audio.getChannelData(0);
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC({ sampleRate: 16000 });
    const CH = 8192;
    let lastPartial = '';
    const feed = (arr, from, len) => {
      const n = Math.min(CH, len);
      const buf = ctx.createBuffer(1, n, 16000);
      buf.copyToChannel(arr.subarray(from, from + n), 0);
      rec.acceptWaveform(buf);
    };
    for (let i = 0; i < data.length; i += CH) {
      feed(data, i, data.length - i);
      if (i % (CH * 6) === 0) await new Promise((r) => setTimeout(r, 0));
    }
    // 一句话结尾要有静音，Vosk 才会「收句」出 result；不补这一段就只剩 partial
    const SIL = new Float32Array(16000);
    for (let i = 0; i < SIL.length; i += CH) feed(SIL, i, SIL.length - i);
    // 等 worker 把队列跑完：有 result 就收；只有 partial 就拿最后一段 partial
    window.__lastPartial = '';
    const w0 = Date.now();
    while (Date.now() - w0 < 12000 && !finals.length) {
      await new Promise((r) => setTimeout(r, 120));
      if (Date.now() - w0 > 1500) {
        try {
          rec.retrieveFinalResult && rec.retrieveFinalResult();
        } catch {
          /* 旧版没有就算了 */
        }
      }
    }
    if (!finals.length) {
      try {
        const last = rec.retrieveFinalResult && rec.retrieveFinalResult();
        if (last && last.result && last.result.text) finals.push(last.result.text);
      } catch {
        /* ignore */
      }
    }
    try {
      rec.remove();
    } catch {
      /* 释放失败不影响结果 */
    }
    if (ctx.close) ctx.close();
    const raw = finals.length ? finals.join('') : onPartial ? window.__lastPartial || '' : '';
    // 注意：必须用 lookahead。「拉 个 往日」这种连续空格，用捕获对会吃掉分隔、留下一个
    const text = raw
      .replace(/([\u4e00-\u9fa5])[\s\u3000]+(?=[\u4e00-\u9fa5])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return { text, ms: Date.now() - t0, engine: 'vosk·small-cn' };
  }

  // ---------------- 课件正文（.pptx / .docx）----------------

  /** 读一个 ZIP 里的条目。课件都是 OOXML（ZIP），浏览器自带的解压就够，不引第三方库 */
  async function zipEntries(buf) {
    const dv = new DataView(buf);
    const u16 = (o) => dv.getUint16(o, true);
    const u32 = (o) => dv.getUint32(o, true);
    // 末尾找「中央目录结束」记录（0x06054b50），注释最长 64KB
    let eocd = -1;
    const from = Math.max(0, buf.byteLength - 65557);
    for (let i = buf.byteLength - 22; i >= from; i -= 1) {
      if (u32(i) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('这不是一个能打开的课件文件（不是 ZIP 结构）');
    const count = u16(eocd + 10);
    let p = u32(eocd + 16);
    const out = new Map();
    const dec = new TextDecoder('utf-8');
    for (let n = 0; n < count && p + 46 <= buf.byteLength; n += 1) {
      if (u32(p) !== 0x02014b50) break;
      const method = u16(p + 10);
      const csize = u32(p + 20);
      const usize = u32(p + 24);
      const nlen = u16(p + 28);
      const elen = u16(p + 30);
      const clen = u16(p + 32);
      const lho = u32(p + 42);
      const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
      p += 46 + nlen + elen + clen;
      // 本地文件头里还带一份文件名/扩展字段长度，数据从那之后开始
      const ln = u16(lho + 26);
      const le = u16(lho + 28);
      const start = lho + 30 + ln + le;
      out.set(name, { method, csize, usize, start });
    }
    return out;
  }

  async function zipRead(buf, ent) {
    const raw = new Uint8Array(buf, ent.start, ent.csize);
    if (ent.method === 0) return new TextDecoder('utf-8').decode(raw);
    if (ent.method !== 8) throw new Error('课件用了这一版解不开的压缩方式（method ' + ent.method + '）');
    if (typeof DecompressionStream === 'undefined') throw new Error('这个浏览器太旧，解不开课件里的压缩内容');
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([raw]).stream().pipeThrough(ds);
    return new TextDecoder('utf-8').decode(await new Response(stream).arrayBuffer());
  }

  function unent(s) {
    return String(s || '')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  /** 把 OOXML 里的文字节点（<a:t> / <w:t>）按段落拼成行：只取原文，不改写、不补全 */
  function xmlText(xml, tag, paraEnd) {
    const segs = String(xml || '')
      .replace(/<a:br\s*\/>|<w:br\s*\/>|<w:tab\s*\/>/g, ' ')
      .split(new RegExp(paraEnd, 'g'));
    const tre = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'g');
    const lines = [];
    segs.forEach((seg) => {
      let line = '';
      let m;
      tre.lastIndex = 0;
      while ((m = tre.exec(seg))) line += unent(m[1]);
      line = line.replace(/\s+/g, ' ').trim();
      if (line) lines.push(line);
    });
    return lines.join('\n');
  }

  /** 课件正文：.pptx 按页给，.docx 整篇给。旧版 .ppt / PDF 这一版读不了，会说清原因 */
  async function docBlob(blob, name) {
    const t0 = Date.now();
    const n = String(name || '').toLowerCase();
    if (/\.ppt$/.test(n)) throw new Error('旧版 .ppt 不是能直接读的格式：请在 PowerPoint 里另存为 .pptx 再导入');
    if (/\.pdf$/.test(n)) throw new Error('PDF 的文字这一版还没解析（只记文件名）；要读内容请先转成 .pptx 或 .docx');
    const isPptx = /\.pptx$/.test(n);
    const isDocx = /\.docx$/.test(n);
    if (!isPptx && !isDocx) throw new Error('这份格式这一版读不了文字（支持 .pptx / .docx）');
    if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('文件读不出来');
    const buf = await blob.arrayBuffer();
    const entries = await zipEntries(buf);
    const pages = [];
    if (isPptx) {
      const names = Array.from(entries.keys())
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
        .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
      if (!names.length) throw new Error('这份 .pptx 里没找到幻灯片（可能文件损坏）');
      for (const k of names) {
        const text = xmlText(await zipRead(buf, entries.get(k)), 'a:t', '<\\/a:p>');
        pages.push({ page: Number(k.match(/(\d+)\.xml$/)[1]), text });
      }
    } else {
      const ent = entries.get('word/document.xml');
      if (!ent) throw new Error('这份 .docx 里没找到正文（可能文件损坏）');
      pages.push({ page: 1, text: xmlText(await zipRead(buf, ent), 'w:t', '<\\/w:p>') });
    }
    const text = pages
      .map((p) => p.text)
      .filter(Boolean)
      .join('\n');
    return {
      text,
      pages: pages.filter((p) => p.text),
      ms: Date.now() - t0,
      engine: isPptx ? 'pptx·slides' : 'docx·document',
    };
  }

  function warm() {
    probe()
      .then((p) => {
        if (p.ocr) ensureOcr().catch(() => {});
        if (p.asr) ensureAsr().catch(() => {});
      })
      .catch(() => {});
  }

  window.ShikeRecog = { probe, ocrBlob, asrBlob, docBlob, warm, _prepare: prepare, _tidy: tidy };
})();
