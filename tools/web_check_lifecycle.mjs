/**
 * 拾课录音 / 导入生命周期回归自检。
 *
 * 这份脚本不需要启动服务或浏览器：先用 Node VM 真跑 recog.js 的
 * Blob.arrayBuffer / FileReader 两条读取路径，再检查 app.js 中保护
 * 录音取消、麦克风断开和导入批次竞态的关键不变量。它是轻量的
 * 预提交回归门，避免“录音读不了”或旧批次迟到结果再次回归。
 *
 * 用法：node tools/web_check_lifecycle.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve('.');
const recogSource = fs.readFileSync(path.join(root, 'web/js/recog.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'web/js/app.js'), 'utf8');
const results = [];

function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log(`FAIL  ${name} · ${error.message}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log(`FAIL  ${name} · ${error.message}`);
  }
}

function recogContext({ withReader = true, decoded = null, vosk = null, autoLoadScript = false } = {}) {
  const reads = [];
  class FakeReader {
    readAsArrayBuffer(blob) {
      reads.push(blob);
      this.result = blob.bytes;
      queueMicrotask(() => this.onload?.());
    }
  }
  class FakeAudioContext {
    decodeAudioData(ab, ok) {
      this.seen = ab;
      ok(decoded || {
        numberOfChannels: 1,
        length: 4,
        sampleRate: 16000,
        duration: 0.00025,
        getChannelData: () => new Float32Array([0, 0.25, 0.5, 1]),
      });
    }
    close() {}
  }
  const document = {
    baseURI: 'https://shike.test/',
    querySelector: () => null,
    createElement: () => ({ remove() {} }),
    head: {
      appendChild(el) {
        if (autoLoadScript) queueMicrotask(() => el.onload?.());
      },
    },
  };
  const context = {
    window: {
      AudioContext: FakeAudioContext,
      webkitAudioContext: null,
      OfflineAudioContext: null,
      ...(vosk ? { Vosk: vosk } : {}),
    },
    document,
    URL,
    console,
    queueMicrotask,
    setTimeout,
    clearTimeout,
  };
  if (withReader) context.FileReader = FakeReader;
  vm.runInNewContext(recogSource, context, { filename: 'web/js/recog.js' });
  return { context, reads };
}

await checkAsync('Blob.arrayBuffer 不存在时用 FileReader 读完整字节并转成 16k', async () => {
  const { context, reads } = recogContext();
  const blob = { bytes: new Uint8Array([7, 8, 9]).buffer };
  const out = await context.window.ShikeRecog._to16k(blob);
  assert.equal(reads.length, 1);
  assert.equal(new Uint8Array(reads[0].bytes)[0], 7);
  assert.deepEqual(Array.from(out), [0, 0.25, 0.5, 1]);
});

await checkAsync('有原生 arrayBuffer 时优先走原生读取，不重复调用 FileReader', async () => {
  const { context, reads } = recogContext();
  const blob = { arrayBuffer: async () => new Uint8Array([4, 5]).buffer };
  const out = await context.window.ShikeRecog._to16k(blob);
  assert.equal(reads.length, 0);
  assert.equal(out.length, 4);
});

await checkAsync('没有 FileReader 时给出明确的本机读取错误', async () => {
  const { context } = recogContext({ withReader: false });
  await assert.rejects(
    context.window.ShikeRecog._to16k({ size: 3 }),
    /当前浏览器没有文件读取能力/,
  );
});

await checkAsync('超过 64 MB 的录音在读取前就被拦下，并说清要切片', async () => {
  const { context, reads } = recogContext();
  await assert.rejects(
    context.window.ShikeRecog._to16k({ size: 65 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(8) }),
    /超过 64 MB[\s\S]*切成较短的片段/,
  );
  assert.equal(reads.length, 0, '超限文件不该先读进内存');
});

await checkAsync('解码后超过 30 分钟的录音会被拦下，不整段送去识别', async () => {
  const { context } = recogContext({
    decoded: {
      numberOfChannels: 1,
      length: 16000,
      sampleRate: 16000,
      duration: 31 * 60,
      getChannelData: () => new Float32Array(16000),
    },
  });
  await assert.rejects(
    context.window.ShikeRecog._to16k({ size: 1024, arrayBuffer: async () => new ArrayBuffer(8) }),
    /超过 30 分钟上限[\s\S]*切成较短的片段/,
  );
});

check('语音模型加载有超时与体积/时长上限，不会无限等待或整段撑爆内存', () => {
  assert.match(recogSource, /const ASR_LOAD_TIMEOUT_MS = 60000/);
  assert.match(recogSource, /const MAX_AUDIO_BYTES = 64 \* 1024 \* 1024/);
  assert.match(recogSource, /const MAX_AUDIO_SECONDS = 30 \* 60/);
  assert.match(recogSource, /Promise\.race\(\[loading, timeout\]\)/);
  assert.match(recogSource, /本机语音组件加载超时/);
  assert.match(recogSource, /s\.asrLoading = null/);
});

check('浏览器解不开录音时给出可执行的下一步，不静默失败', () => {
  assert.match(recogSource, /这段录音在浏览器里解不开（格式不支持或文件损坏）[\s\S]*文件没有上传/);
  assert.match(recogSource, /当前浏览器没有音频解码能力/);
});

check('录音转写有 AbortController、过期操作令牌和按钮恢复', () => {
  assert.match(appSource, /const controller = typeof AbortController === 'function' \? new AbortController\(\) : null/);
  assert.match(appSource, /recAsrController\.abort\(\)/);
  assert.match(appSource, /op !== recAsrToken \|\| pendingAudio !== audio/);
  assert.match(appSource, /btn\.disabled = false/);
  assert.match(appSource, /在听写…/);
});

check('离开页面或关闭录音面板会释放录音、播放器和待处理音频', () => {
  assert.match(appSource, /function abortRecOnPageHide\(force = false\)/);
  assert.match(appSource, /function clearPendingAudio\(\)/);
  assert.match(appSource, /window\.addEventListener\('pagehide'/);
  assert.match(appSource, /URL\.revokeObjectURL\(pendingAudio\.url\)/);
  assert.match(appSource, /pendingAudio = null/);
});

check('麦克风 track ended 会停止当前录音并保留可重录状态', () => {
  assert.match(appSource, /track\.addEventListener\('ended', onTrackEnded, \{ once: true \}\)/);
  assert.match(appSource, /if \(rec !== r\) return;\s*abortRec\(\);/s);
  assert.match(appSource, /麦克风已断开，请重录或直接写字/);
  assert.match(appSource, /r\.stream\.getTracks\(\)\.forEach\(\(track\) => track\.removeEventListener/);
});

check('导入新批次和异步识别结果都有 batch/token 过期保护', () => {
  assert.match(appSource, /function cancelIngRun\(render = true\)/);
  assert.match(appSource, /state\.ingest\.batchId === run\.batchId/);
  assert.match(appSource, /const stopIfStale = \(\) =>/);
  assert.match(appSource, /if \(!current\(\) \|\| \(signal && signal\.aborted\)\)/);
  assert.match(appSource, /state\.ingest\.batchId === batchId/);
  assert.match(appSource, /originBatchId/);
});

check('关闭导入浮层会取消正在进行的识别，不让迟到结果进入 done', () => {
  const start = appSource.indexOf('function closeOverlay(');
  assert.ok(start >= 0, '找不到 closeOverlay');
  const body = appSource.slice(start, start + 1800);
  assert.match(body, /cancelIngRun\(\)/);
  assert.match(appSource, /if \(e && e\.name === 'AbortError'\) return;/);
});

const failed = results.filter((item) => !item.ok);
console.log(`\n生命周期自检：${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  process.exitCode = 1;
}
