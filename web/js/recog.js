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

  const PAGE_FILE = typeof location !== 'undefined' && location.protocol === 'file:';
  const LOCAL_SERVICE = String((typeof window !== 'undefined' && window.SHIKE_LOCAL_ORIGIN) || 'http://127.0.0.1:8791').replace(/\/+$/, '');
  // 直接用 file:// 打开时，浏览器不允许 fetch 本地模型文件；若本机服务在跑，
  // 就借用它同源的 vendor 资源（服务已对静态资源放开 CORS）。
  const ASSET_ROOT = PAGE_FILE ? new URL('vendor/', LOCAL_SERVICE + '/').href : new URL('vendor/', document.baseURI).href;
  const OCR_DIR = new URL('ocr/', ASSET_ROOT).href.replace(/\/$/, '');
  const ASR_DIR = new URL('asr/', ASSET_ROOT).href.replace(/\/$/, '');
  const s = { ocrWorker: null, ocrLoading: null, asrModel: null, asrLoading: null, probed: null };
  const ASR_LOAD_TIMEOUT_MS = 60000;
  const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
  const MAX_AUDIO_SECONDS = 30 * 60;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const el = document.createElement('script');
      el.src = src;
      el.onload = () => resolve();
      el.onerror = () => {
        el.remove();
        reject(new Error('加载失败：' + src));
      };
      document.head.appendChild(el);
    });
  }

  async function head(url, signal) {
    throwIfAborted(signal);
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store', signal });
      return r.ok;
    } catch (e) {
      if (signal && signal.aborted) throw abortError();
      return false;
    }
  }

  /** 有的静态服务器不支持 HEAD，或只对 GET 回 200；HEAD 失败时用 GET 只看响应头再丢掉正文 */
  async function reachable(url, signal) {
    if (await head(url, signal)) return true;
    throwIfAborted(signal);
    try {
      const r = await fetch(url, { method: 'GET', cache: 'no-store', signal });
      const ok = r.ok;
      try { if (r.body && typeof r.body.cancel === 'function') r.body.cancel().catch(() => {}); } catch { /* 丢掉正文即可 */ }
      return ok;
    } catch (e) {
      if (signal && signal.aborted) throw abortError();
      return false;
    }
  }

  async function probe(signal) {
    // 只有整套资源都确认可用时才缓存；临时 404/网络失败不会把“不可用”记一辈子。
    if (s.probed && s.probedAt && Date.now() - s.probedAt < 30000) return s.probed;
    throwIfAborted(signal);
    const checks = [
      { group: 'ocr', label: 'web/vendor/ocr/tesseract.min.js', url: OCR_DIR + '/tesseract.min.js' },
      { group: 'ocr', label: 'web/vendor/ocr/worker.min.js', url: OCR_DIR + '/worker.min.js' },
      { group: 'ocr', label: 'web/vendor/ocr/chi_sim.traineddata.gz', url: OCR_DIR + '/chi_sim.traineddata.gz' },
      { group: 'ocr', label: 'web/vendor/ocr/eng.traineddata.gz', url: OCR_DIR + '/eng.traineddata.gz' },
      { group: 'asr', label: 'web/vendor/asr/vosk.js', url: ASR_DIR + '/vosk.js' },
      { group: 'asr', label: 'web/vendor/asr/model.tar.gz', url: ASR_DIR + '/model.tar.gz' },
    ];
    const got = await Promise.all(checks.map((c) => reachable(c.url, signal)));
    throwIfAborted(signal);
    const missing = { ocr: [], asr: [] };
    checks.forEach((c, i) => { if (!got[i]) missing[c.group].push(c.label); });
    const result = {
      ocr: missing.ocr.length === 0,
      asr: missing.asr.length === 0,
      missing,
      why: { ocr: '', asr: '' },
    };
    if (missing.ocr.length) {
      if (PAGE_FILE) {
        result.why.ocr = '当前是直接打开本地页面（file://），本机识别资源读不到。请先运行 tools\\serve.cmd 启动本机服务，再回到这个页面重试'
          + (missing.ocr.length === 4 ? '。' : '；仍缺：' + missing.ocr.join('、') + '。');
      } else {
        result.why.ocr = '识别组件没装全：缺少 ' + missing.ocr.join('、') + '。请确认 web/vendor/ocr 完整，或运行 tools\\get_models.ps1 重新下载。如果这是别的预览器或静态托管，请改用 http://127.0.0.1:8791/ 打开。';
      }
    }
    if (missing.asr.length) {
      result.why.asr = '语音识别组件没装：缺少 ' + missing.asr.join('、') + '。请确认 web/vendor/asr 完整，或运行 tools\\get_models.ps1 重新下载。';
    }
    if (result.ocr && result.asr) {
      s.probed = result;
      s.probedAt = Date.now();
    } else {
      s.probed = null;
      s.probedAt = 0;
    }
    return result;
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
        workerBlobURL: PAGE_FILE,
        logger: (m) => {
          if (onLog && m && (m.status === 'recognizing text' || m.progress > 0.999)) onLog(m);
        },
      });
      s.ocrWorker = w;
      return w;
    })().catch((e) => {
      s.ocrLoading = null;
      throw e;
    });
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

  /** 把 Tesseract 的分块结果摊平成带坐标的词，供课表按星期列/时间行拼格子 */
  function ocrWords(data) {
    const out = [];
    let lineNo = 0;
    const blocks = data && Array.isArray(data.blocks) ? data.blocks : [];
    blocks.forEach((block) => {
      (block.paragraphs || []).forEach((para) => {
        (para.lines || []).forEach((line) => {
          const thisLine = lineNo;
          lineNo += 1;
          (line.words || []).forEach((w) => {
            if (!w || !w.text || !w.bbox) return;
            const text = String(w.text).trim();
            if (!text) return;
            out.push({
              text,
              x0: Math.round(Number(w.bbox.x0) || 0),
              y0: Math.round(Number(w.bbox.y0) || 0),
              x1: Math.round(Number(w.bbox.x1) || 0),
              y1: Math.round(Number(w.bbox.y1) || 0),
              conf: Math.round(Number(w.confidence) || 0),
              line: thisLine,
            });
          });
        });
      });
    });
    return out;
  }

  async function ocrBlob(blob, onLog) {
    const p = await probe();
    if (!p.ocr) throw new Error(p.why.ocr || 'OCR 组件不可用');
    const t0 = Date.now();
    const worker = await ensureOcr(onLog);
    const src = await blobToDataUrl(blob);
    const prep = await prepare(src, 1400);
    if (onLog) onLog({ status: 'loading language traineddata', progress: 0.2 });
    const res = await worker.recognize(prep.dataUrl, {}, { blocks: true, text: true });
    const text = tidy(res.data && res.data.text);
    return {
      text,
      lines: text ? text.split('\n').map((t) => t.trim()).filter(Boolean) : [],
      words: ocrWords(res.data),
      width: prep.w,
      height: prep.h,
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
      let timer = 0;
      try {
        const loading = window.Vosk.createModel(ASR_DIR + '/model.tar.gz');
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('本机语音组件加载超时（模型较大或浏览器阻止了读取）。请刷新后重试，或直接写字。')), ASR_LOAD_TIMEOUT_MS);
        });
        s.asrModel = await Promise.race([loading, timeout]);
        return s.asrModel;
      } finally {
        if (timer) clearTimeout(timer);
      }
    })().catch((e) => {
      s.asrLoading = null;
      const cause = e && e.message ? e.message : '本机语音组件没加载起来，请刷新后重试';
      const err = new Error(String(cause).slice(0, 120));
      err.cause = e;
      throw err;
    });
    return s.asrLoading;
  }

  function audioContextCtor() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function offlineAudioContextCtor() {
    return window.OfflineAudioContext || window.webkitOfflineAudioContext || null;
  }

  function monoSamples(buf) {
    const channels = Math.max(1, Number(buf.numberOfChannels) || 1);
    const n = Math.max(1, Number(buf.length) || 1);
    const out = new Float32Array(n);
    for (let c = 0; c < channels; c += 1) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < n; i += 1) out[i] += ch[i] / channels;
    }
    return out;
  }

  // OfflineAudioContext 在部分内置浏览器/隐私模式里不存在；线性重采样是可用的最后一道本机降级。
  function linearResample(samples, fromRate, toRate) {
    if (fromRate === toRate) return samples;
    const n = Math.max(1, Math.round(samples.length * toRate / fromRate));
    const out = new Float32Array(n);
    const step = fromRate / toRate;
    for (let i = 0; i < n; i += 1) {
      const at = i * step;
      const left = Math.min(samples.length - 1, Math.floor(at));
      const right = Math.min(samples.length - 1, left + 1);
      const frac = at - left;
      out[i] = samples[left] * (1 - frac) + samples[right] * frac;
    }
    return out;
  }

  function decodeAudioData(ctx, ab) {
    return new Promise((resolve, reject) => {
      let result;
      try {
        result = ctx.decodeAudioData(ab.slice(0), resolve, reject);
      } catch (e) {
        reject(e);
        return;
      }
      // 新浏览器返回 Promise；旧实现只走上面的回调。
      if (result && typeof result.then === 'function') result.then(resolve, reject);
    });
  }

  function blobToArrayBuffer(blob) {
    if (!blob) return Promise.reject(new Error('文件读不出来'));
    if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
    if (typeof FileReader === 'undefined') return Promise.reject(new Error('当前浏览器没有文件读取能力'));
    return new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onload = () => resolve(rd.result);
      rd.onerror = () => reject(new Error('文件读不出来'));
      try { rd.readAsArrayBuffer(blob); } catch (e) { reject(e); }
    });
  }

  function abortError() {
    const e = new Error('听写已取消');
    e.name = 'AbortError';
    return e;
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) throw abortError();
  }

  /** 任意采样率 → 16k 单声道 Float32；不把音频块再交给 AudioContext，避免录音读取在受限浏览器中失败 */
  async function to16k(blob, signal) {
    throwIfAborted(signal);
    if (!blob) throw new Error('录音文件读不出来：请重新选择文件');
    if (Number(blob.size) > MAX_AUDIO_BYTES) {
      throw new Error('这段录音超过 ' + Math.round(MAX_AUDIO_BYTES / 1048576) + ' MB，整段解码会让页面卡死；请先切成较短的片段再试。文件没有上传。');
    }
    const ab = await blobToArrayBuffer(blob);
    throwIfAborted(signal);
    if (!ab.byteLength) throw new Error('录音文件是空的，换一个再试');
    const AC = audioContextCtor() || offlineAudioContextCtor();
    if (!AC) throw new Error('当前浏览器没有音频解码能力；请用 Edge / Chrome，或先转成 M4A / MP3 / WAV 再试');
    let ctx;
    let buf;
    let offlineOnly = !audioContextCtor();
    try {
      ctx = offlineOnly ? new AC(1, 1, 16000) : new AC();
      buf = await decodeAudioData(ctx, ab);
    } catch (e) {
      const err = new Error('这段录音在浏览器里解不开（格式不支持或文件损坏）。请转成 M4A / MP3 / WAV 再试；文件没有上传。');
      err.cause = e;
      throw err;
    } finally {
      // OfflineAudioContext 没有 close()，只在真 AudioContext 上关闭。
      try { if (ctx && !offlineOnly && ctx.close) await ctx.close(); } catch { /* 解码已完成，关闭失败不影响结果 */ }
    }
    throwIfAborted(signal);
    const rate = 16000;
    const fromRate = Number(buf.sampleRate) || rate;
    const seconds = Number(buf.duration) || (Number(buf.length) || 0) / fromRate;
    if (seconds > MAX_AUDIO_SECONDS) {
      throw new Error('这段录音约 ' + Math.round(seconds / 60) + ' 分钟，超过 ' + Math.round(MAX_AUDIO_SECONDS / 60) + ' 分钟上限；请先切成较短的片段再试。文件没有上传。');
    }
    const mono = monoSamples(buf);
    if (fromRate === rate) return mono;

    const Off = offlineAudioContextCtor();
    if (Off) {
      try {
        const len = Math.max(1, Math.ceil(mono.length * rate / fromRate));
        const off = new Off(1, len, rate);
        const source = off.createBufferSource();
        const input = off.createBuffer(1, mono.length, fromRate);
        input.copyToChannel(mono, 0);
        source.buffer = input;
        source.connect(off.destination);
        source.start(0);
        const out = await off.startRendering();
        throwIfAborted(signal);
        return out.getChannelData(0).slice();
      } catch (e) {
        // 取消必须立即结束；只有离线上下文本身失败时才走纯 JS 降级。
        throwIfAborted(signal);
        // 这类失败常见于超长或受限的离线上下文，继续使用下面的纯 JS 降级。
      }
    }
    throwIfAborted(signal);
    return linearResample(mono, fromRate, rate);
  }

  async function asrBlob(blob, onPartial, options = {}) {
    const signal = options && options.signal;
    throwIfAborted(signal);
    const p = await probe(signal);
    throwIfAborted(signal);
    if (!p.asr) throw new Error(p.why.asr || '语音识别组件不可用');
    const t0 = Date.now();
    throwIfAborted(signal);
    const model = await ensureAsr();
    throwIfAborted(signal);
    const audio = await to16k(blob, signal);
    throwIfAborted(signal);
    const rec = new model.KaldiRecognizer(16000);
    const finals = [];
    let replies = 0;
    let lastPartial = '';
    let workerError = '';
    rec.on('result', (m) => {
      replies += 1;
      const t = m && m.result && m.result.text;
      if (t) finals.push(t);
    });
    rec.on('partialresult', (m) => {
      replies += 1;
      const p = ((m && m.result && m.result.partial) || '').trim();
      if (p) lastPartial = p;
      if (onPartial && p) onPartial(p);
    });
    rec.on('error', (m) => {
      workerError = String((m && m.error) || '听写组件出错').slice(0, 120);
    });
    const data = audio;
    if (!data || !data.length) throw new Error('录音解码后没有音频数据；换一个文件再试');
    const CH = 8192;
    let queued = 0;
    const feed = (arr, from, len) => {
      throwIfAborted(signal);
      const n = Math.min(CH, len);
      rec.acceptWaveformFloat(arr.subarray(from, from + n), 16000);
      queued += 1;
    };
    const durationMs = Math.round((data.length / 16000) * 1000);
    try {
      let progressAt = Date.now();
      for (let i = 0; i < data.length; i += CH) {
        feed(data, i, data.length - i);
        // 每几块让出主线程，页面上的「正在听…」才有机会更新
        if (Date.now() - progressAt > 120) {
          throwIfAborted(signal);
          await new Promise((r) => setTimeout(r, 0));
          progressAt = Date.now();
        }
      }
      // 一句话结尾要有静音，Vosk 才会「收句」出 result
      const SIL = new Float32Array(16000);
      for (let i = 0; i < SIL.length; i += CH) feed(SIL, i, SIL.length - i);
      // 等全部音频块和 FinalResult 哨兵返回，避免长录音只保留开头。
      rec.retrieveFinalResult();
      const waitMs = Math.max(30000, Math.min(30 * 60 * 1000, durationMs * 4 + 30000));
      const w0 = Date.now();
      while (!workerError && replies < queued + 1 && Date.now() - w0 < waitMs) {
        throwIfAborted(signal);
        await new Promise((r) => setTimeout(r, 30));
      }
    } finally {
      try { rec.remove(); } catch { /* 释放失败不影响结果 */ }
    }
    throwIfAborted(signal);
    if (workerError) throw new Error('本机听写出错：' + workerError);
    if (replies < queued + 1) {
      throw new Error('本机听写超时（这段录音约 ' + Math.max(1, Math.round(durationMs / 1000)) + ' 秒）。可以拆短再试；文件没有上传。');
    }
    const tidy = (s) =>
      String(s || '')
        // 注意：必须用 lookahead。「拉 个 往日」这种连续空格，用捕获对会吃掉分隔、留下一个
        .replace(/([\u4e00-\u9fa5])[\s\u3000]+(?=[\u4e00-\u9fa5])/g, '$1')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    // 每句 Vosk result 单独成行：导入时按行切重点，不能让两句话粘成一行
    const raw = finals.length ? finals.map(tidy).filter(Boolean).join('\n') : tidy(lastPartial);
    const text = raw.replace(/\n{2,}/g, '\n').trim();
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
    if (!blob) throw new Error('文件读不出来');
    const buf = await blobToArrayBuffer(blob);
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

  function xlsxAttr(tag, name) {
    const m = String(tag || '').match(new RegExp('\\b' + name + '\\s*=\\s*("[^"]*"|\'[^\']*\')', 'i'));
    return m ? unent(m[1].slice(1, -1)) : '';
  }

  function xlsxTextNodes(xml) {
    let out = '';
    const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let m;
    while ((m = re.exec(String(xml || '')))) out += unent(m[1]);
    return out;
  }

  function xlsxTimeStyles(stylesXml) {
    const builtin = new Set([18, 19, 20, 21, 45, 46, 47]);
    const custom = new Map();
    const nf = String(stylesXml || '').match(/<numFmts\b[^>]*>([\s\S]*?)<\/numFmts>/i);
    if (nf) {
      const re = /<numFmt\b[^>]*\/?>/g;
      let m;
      while ((m = re.exec(nf[1]))) {
        const id = Number(xlsxAttr(m[0], 'numFmtId'));
        const code = xlsxAttr(m[0], 'formatCode').replace(/"[^"]*"/g, '').replace(/\\./g, '');
        if (Number.isFinite(id) && /\[h+\]|[hs]/i.test(code)) custom.set(id, true);
      }
    }
    const set = new Set();
    const xfs = String(stylesXml || '').match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i);
    if (xfs) {
      const re = /<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g;
      let m;
      let idx = 0;
      while ((m = re.exec(xfs[1]))) {
        const id = Number(xlsxAttr(m[0], 'numFmtId'));
        if (builtin.has(id) || custom.has(id)) set.add(idx);
        idx += 1;
      }
    }
    return set;
  }

  function xlsxColIndex(letters) {
    let n = 0;
    const s = String(letters || '').toUpperCase();
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i) - 64;
      if (c < 1 || c > 26) return -1;
      n = n * 26 + c;
    }
    return n - 1;
  }

  function xlsxTimeFromFraction(v) {
    const total = Math.round(Number(v) * 1440);
    if (!Number.isFinite(total) || total < 0 || total >= 1440) return '';
    const hh = String(Math.floor(total / 60)).padStart(2, '0');
    const mm = String(total % 60).padStart(2, '0');
    return hh + ':' + mm;
  }

  /**
   * 读 .xlsx 的单元格文本。复用课件用的 ZIP 读取与浏览器自带解压，不引第三方库。
   * 返回 {sheets:[{name,rows:[[string]]}], engine, ms}，只负责取值，不猜课表结构。
   */
  async function xlsxSheets(blob) {
    const t0 = Date.now();
    if (!blob) throw new Error('文件读不出来');
    const buf = await blobToArrayBuffer(blob);
    const entries = await zipEntries(buf);
    const get = async (name, maxBytes) => {
      const ent = entries.get(name);
      if (!ent) return '';
      if (maxBytes && ent.usize > maxBytes) throw new Error('Excel 工作表内容过大，请只保留课表所在的工作表再导入');
      return zipRead(buf, ent);
    };
    const readCell = (attrs, body, shared, timeStyles) => {
      const t = xlsxAttr(attrs, 't');
      const s = Number(xlsxAttr(attrs, 's'));
      const vm = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
      const v = vm ? unent(vm[1]) : '';
      if (t === 's') return shared[Number(v)] != null ? shared[Number(v)] : '';
      if (t === 'inlineStr') return xlsxTextNodes(body);
      if (t === 'str' || t === 'd') return v;
      if (t === 'b') return v === '1' ? 'TRUE' : (v === '0' ? 'FALSE' : v);
      if (t === 'e') return '';
      if (v === '') return '';
      if (timeStyles.has(s) && Number.isFinite(Number(v))) {
        const time = xlsxTimeFromFraction(v);
        if (time) return time;
      }
      return v;
    };
    const parseSheet = (xml, shared, timeStyles) => {
      const rows = [];
      const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
      let rm;
      let autoRow = 0;
      while ((rm = rowRe.exec(xml))) {
        if (rows.length >= 1000) throw new Error('Excel 行数太多（最多读 1000 行），请只保留课表部分再导入');
        const r = Number(xlsxAttr(rm[1], 'r')) || (autoRow + 1);
        autoRow = r;
        if (r < 1 || r > 1000) continue;
        const cells = [];
        const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cm;
        let autoCol = 0;
        while ((cm = cellRe.exec(rm[2]))) {
          const ref = xlsxAttr(cm[1], 'r');
          const letters = (ref.match(/^([A-Z]+)/i) || [])[1];
          const ci = letters ? xlsxColIndex(letters) : autoCol;
          autoCol = ci + 1;
          if (ci < 0 || ci >= 64) continue;
          const text = readCell(cm[1], cm[2] || '', shared, timeStyles);
          if (text !== '') cells[ci] = text;
        }
        if (!cells.some((c) => c != null && String(c).trim() !== '')) continue;
        const row = [];
        for (let i = 0; i < cells.length; i += 1) row.push(cells[i] == null ? '' : String(cells[i]));
        rows[r - 1] = row;
      }
      // 行号稀疏时中间的行留空行，列取所有行里最宽的一行补齐
      const width = rows.reduce((w, row) => Math.max(w, row ? row.length : 0), 0);
      for (let i = 0; i < rows.length; i += 1) {
        if (!rows[i]) rows[i] = [];
        while (rows[i].length < width) rows[i].push('');
      }
      return rows.filter((row, i) => row.length || i < rows.length);
    };
    const sharedXml = await get('xl/sharedStrings.xml', 8 * 1024 * 1024);
    const shared = [];
    if (sharedXml) {
      const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
      let m;
      while ((m = re.exec(sharedXml))) shared.push(xlsxTextNodes(m[1]));
    }
    const timeStyles = xlsxTimeStyles(await get('xl/styles.xml', 4 * 1024 * 1024));
    let sheets = [];
    const workbookXml = await get('xl/workbook.xml', 2 * 1024 * 1024);
    const relsXml = await get('xl/_rels/workbook.xml.rels', 2 * 1024 * 1024);
    const rels = new Map();
    if (relsXml) {
      const re = /<Relationship\b[^>]*\/?>/g;
      let m;
      while ((m = re.exec(relsXml))) rels.set(xlsxAttr(m[0], 'Id'), xlsxAttr(m[0], 'Target'));
    }
    if (workbookXml) {
      const re = /<sheet\b[^>]*\/?>/g;
      let m;
      let auto = 0;
      while ((m = re.exec(workbookXml))) {
        const name = xlsxAttr(m[0], 'name') || ('Sheet' + (auto + 1));
        const rid = xlsxAttr(m[0], 'r:id') || xlsxAttr(m[0], 'id');
        let target = rels.get(rid) || '';
        if (target) {
          target = target.replace(/^\/+/, '');
          if (!/^xl\//i.test(target)) target = 'xl/' + target.replace(/^\.?\//, '');
          target = target.replace(/\/\.\//g, '/');
        }
        if (target && entries.has(target)) sheets.push({ name, target });
        auto += 1;
      }
    }
    if (!sheets.length) {
      const names = Array.from(entries.keys()).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
        .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
      sheets = names.map((target, i) => ({ name: 'Sheet' + (i + 1), target }));
    }
    if (!sheets.length) throw new Error('这个 .xlsx 里没找到工作表（可能文件损坏或不是 Excel 工作簿）');
    const out = [];
    for (const s of sheets) {
      const xml = await get(s.target, 8 * 1024 * 1024);
      out.push({ name: s.name, rows: parseSheet(xml, shared, timeStyles) });
    }
    return { sheets: out, engine: 'xlsx·zip', ms: Date.now() - t0 };
  }

  function warm() {
    probe()
      .then((p) => {
        if (p.ocr) ensureOcr().catch(() => {});
        if (p.asr) ensureAsr().catch(() => {});
      })
      .catch(() => {});
  }

  // 私有诊断钩子仅供 tools/web_check_rec.mjs 做兼容性回归，不作为产品 API。
  window.ShikeRecog = {
    probe,
    ocrBlob,
    asrBlob,
    docBlob,
    xlsxSheets,
    warm,
    _prepare: prepare,
    _tidy: tidy,
    _to16k: to16k,
    _linearResample: linearResample,
  };
})();
