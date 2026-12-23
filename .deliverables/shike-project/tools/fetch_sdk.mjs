// Fetch the Android SDK packages directly from Google's repository.
//
// sdkmanager failed here with "IO exception while downloading manifest" even though
// dl.google.com is reachable from node -- some TLS/proxy quirk in the JDK's HTTP client.
// The repository manifest lists the exact archive URLs, so we can skip sdkmanager
// entirely and unpack the same zips into the same directory layout.
import { mkdir, writeFile, stat, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// fileURLToPath, not URL.pathname: on Windows the pathname is percent-encoded,
// which turns the workspace name into "AI+%E5%AD%A6%E4%B9%A0%E5%8A%9B" and mkdir fails.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLCHAIN = path.join(ROOT, '.toolchain');
const SDK = path.join(TOOLCHAIN, 'android-sdk');
const CACHE = path.join(TOOLCHAIN, '_sdk');
const MANIFEST = 'https://dl.google.com/android/repository/repository2-3.xml';

const WANTED = [
  { path: 'platform-tools', dest: 'platform-tools' },
  { path: 'platforms;android-35', dest: 'platforms' },
  { path: 'build-tools;35.0.0', dest: 'build-tools' },
];

function log(...a) { console.log(...a); }

async function getText(url) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.text();
}

/** Pull one <remotePackage path="..."> block out of the manifest and read its Windows archive. */
function findPackage(xml, pkgPath) {
  const marker = `<remotePackage path="${pkgPath}">`;
  const start = xml.indexOf(marker);
  if (start < 0) throw new Error(`package not in manifest: ${pkgPath}`);
  const end = xml.indexOf('</remotePackage>', start);
  const block = xml.slice(start, end);

  // Prefer the archive whose <host-os> is windows (or one with no host-os at all).
  const archives = [...block.matchAll(/<archive>([\s\S]*?)<\/archive>/g)].map((m) => m[1]);
  const pick = (list) => {
    const win = list.find((a) => /<host-os>windows<\/host-os>/.test(a));
    const any = list.find((a) => !/<host-os>/.test(a));
    return win ?? any ?? list[list.length - 1];
  };
  const arch = pick(archives);
  const raw = /<url>([^<]+)<\/url>/.exec(arch)?.[1];
  const size = Number(/<size>(\d+)<\/size>/.exec(arch)?.[1] ?? 0);
  if (!raw) throw new Error(`no archive url for ${pkgPath}`);
  // The manifest stores bare file names; resolve them against the repository root.
  const url = new URL(raw, MANIFEST).href;
  return { url, size: size || undefined };
}

const xml = await getText(MANIFEST);
await mkdir(CACHE, { recursive: true });

const jobs = WANTED.map((w) => ({ ...w, ...findPackage(xml, w.path) }));
for (const j of jobs) log(`[manifest] ${j.path} -> ${j.url} (${j.size ? (j.size / 1048576).toFixed(1) + ' MB' : 'size?'})`);

await mkdir(SDK, { recursive: true });
for (const j of jobs) {
  const name = path.basename(new URL(j.url).pathname);
  const out = path.join(CACHE, name);
  try {
    const s = await stat(out);
    if (j.size && s.size === j.size) { log(`[skip] ${name} already ${(s.size / 1048576).toFixed(1)} MB`); continue; }
  } catch { /* not downloaded yet */ }

  log(`[get] ${name}`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try { await rm(out, { force: true }); } catch { /* ignore */ }
    try {
      const res = await fetch(j.url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${j.url}`);
      const total = Number(res.headers.get('content-length') ?? j.size ?? 0);
      let got = 0;
      let lastPct = -1;
      const file = createWriteStream(out);
      for await (const chunk of res.body) {
        got += chunk.length;
        if (!file.write(chunk)) await new Promise((r) => file.once('drain', r));
        const pct = total ? Math.floor((got / total) * 10) : -1;
        if (pct !== lastPct) { lastPct = pct; log(`  ${pct * 10}%  ${(got / 1048576).toFixed(1)} MB`); }
      }
      file.end();
      await new Promise((r) => file.once('close', r));
      if (total && got < total) throw new Error(`short read ${got}/${total}`);
      log(`[ok] ${name} ${(got / 1048576).toFixed(1)} MB`);
      break;
    } catch (e) {
      log(`[retry ${attempt}] ${name}: ${e.message}`);
      if (attempt === 3) throw e;
    }
  }
}

log('');
log('=== archives ===');
for (const j of jobs) log(`  ${path.basename(new URL(j.url).pathname)}  ->  ${j.dest}`);
