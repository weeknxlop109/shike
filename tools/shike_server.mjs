/**
 * 拾课的固定监听端口与本地服务启动器。
 *
 * 正式拾课只使用 8791；8787 留给别的项目，不抢、不探测、不自动回退。
 * 截图与自检脚本默认调用 ensureShikeServer() 使用正式端口；专项测试可显式传隔离端口：
 *   - 目标端口上已经是拾课（/api/health 的 name === 'shike'）：复用现有服务；
 *   - 目标端口空着：启动 tools/qa_service.mjs，脚本结束时只关闭自己启动的进程；
 *   - 目标端口被别的项目占了：直接报错，绝不把别人的页面当拾课。
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// 正式拾课入口固定为 8791；测试脚本如需隔离端口，显式传 ensureShikeServer({ port })。
export const SHIKE_PORT = 8791;
export const SHIKE_BASE = `http://127.0.0.1:${SHIKE_PORT}`;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVICE = path.join(HERE, 'qa_service.mjs');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function health(base, timeoutMs = 700) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${base}/api/health`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const body = await response.json();
    return body && body.ok ? body : { error: 'health 返回异常' };
  } catch (error) {
    return { error: error?.name === 'AbortError' ? 'timeout' : String(error?.message || error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 确认端口上是拾课；没有拾课时启动一个。返回的 stop() 只关闭本次启动的服务。
 * @param {{port?: number}} [options]
 */
export async function ensureShikeServer({ port = SHIKE_PORT } = {}) {
  const base = `http://127.0.0.1:${port}`;
  const current = await health(base);
  if (current.name === 'shike') {
    return { base, port, reused: true, child: null, stop() {} };
  }

  const child = spawn(process.execPath, [SERVICE], {
    env: { ...process.env, SHIKE_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let exited = false;
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  child.on('exit', () => {
    exited = true;
  });

  for (let i = 0; i < 100; i += 1) {
    if (exited) break;
    const now = await health(base, 500);
    if (now.name === 'shike') {
      return {
        base,
        port,
        reused: false,
        child,
        stop() {
          if (!exited) child.kill();
        },
      };
    }
    await sleep(150);
  }

  if (!exited) child.kill();
  const reason = output.trim().split(/\r?\n/).slice(-3).join(' | ');
  throw new Error(
    `端口 ${port} 上没有跑起拾课服务（${reason || '没有响应'}）。截图脚本不会改用别的端口。`,
  );
}
