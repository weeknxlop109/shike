// 自举构建工具链。本机只有 JDK 24/25/27，AGP 8.x 对它们支持不可靠，
// 因此额外拉一个 JDK 21 作为构建用 JDK；Gradle 官方发行站与 GitHub 均不可达，
// 改走国内镜像；Android SDK 只有 dl.google.com 一个官方可达源。
// 用法: node tools/bootstrap_toolchain.mjs
import { createWriteStream } from "node:fs";
import { mkdir, stat, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import path from "node:path";

const root = "E:/dswork/AI+学习力/.toolchain";

const jobs = [
  {
    name: "jdk21.zip",
    url: "https://mirrors.tuna.tsinghua.edu.cn/Adoptium/21/jdk/x64/windows/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip",
    fallback: "https://mirrors.huaweicloud.com/openjdk/21.0.2/openjdk-21.0.2_windows-x64_bin.zip",
    minBytes: 150 * 1048576,
  },
  {
    name: "gradle-8.13-bin.zip",
    url: "https://mirrors.cloud.tencent.com/gradle/gradle-8.13-bin.zip",
    fallback: "https://mirrors.huaweicloud.com/gradle/gradle-8.13-bin.zip",
    minBytes: 100 * 1048576,
  },
  {
    name: "commandlinetools-win.zip",
    url: "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip",
    minBytes: 80 * 1048576,
  },
];

await mkdir(root, { recursive: true });

async function download({ name, url, fallback, minBytes }) {
  const dest = path.join(root, name);
  try {
    const st = await stat(dest);
    if (st.size >= minBytes) {
      console.log(`[skip] ${name} 已有 ${(st.size / 1048576).toFixed(1)} MB`);
      return { name, ok: true, skipped: true };
    }
  } catch {
    /* 不存在则继续 */
  }

  for (const src of [url, ...(fallback ? [fallback] : [])]) {
    const t0 = Date.now();
    try {
      console.log(`[get ] ${name} <- ${src}`);
      const r = await fetch(src, { signal: AbortSignal.timeout(1800000), redirect: "follow" });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const total = Number(r.headers.get("content-length") || 0);
      let got = 0;
      let lastLog = 0;
      const out = createWriteStream(dest);
      const tap = new TransformStream({
        transform(chunk, ctrl) {
          got += chunk.byteLength;
          if (Date.now() - lastLog > 20000) {
            lastLog = Date.now();
            const pct = total ? ((got / total) * 100).toFixed(1) + "%" : "?";
            const rate = (got / 1048576 / ((Date.now() - t0) / 1000)).toFixed(2);
            console.log(`   ... ${(got / 1048576).toFixed(1)}MB ${pct} @ ${rate}MB/s`);
          }
          ctrl.enqueue(chunk);
        },
      });
      await pipeline(r.body.pipeThrough(tap), out);
      const sz = (await stat(dest)).size;
      if (sz < minBytes) throw new Error(`文件过小 ${sz}`);
      console.log(`[ok  ] ${name} ${(sz / 1048576).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      return { name, ok: true, size: sz };
    } catch (e) {
      console.log(`[fail] ${name} <- ${src}: ${e.message}`);
      await rm(dest, { force: true });
    }
  }
  return { name, ok: false };
}

const results = [];
for (const j of jobs) results.push(await download(j));
console.log("\n=== 结果 ===");
for (const r of results) console.log(`${r.ok ? "OK  " : "FAIL"} ${r.name}${r.skipped ? " (cached)" : ""}`);
