import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { verifyR7Peer } from './r7-peer.mjs';
import { discoverR7Installation } from './windows.mjs';

async function hasConfiguredExecutable(path) {
  try { return (await stat(path)).isFile(); }
  catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

export async function startLauncher({ executable, port = 47848, authorize, launch, ready } = {}) {
  authorize ??= async socket => verifyR7Peer(socket, await discoverR7Installation());
  ready ??= async () => {
    const response = await fetch('http://127.0.0.1:47847/health', { signal: AbortSignal.timeout(1000) });
    return response.ok && (await response.json()).service === 'r7-ai-assistant-host';
  };
  let launchedProcess;
  launch ??= () => {
    if (launchedProcess) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const child = spawn(executable, [], { cwd: dirname(executable), detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { launchedProcess = child; child.unref(); resolve(); });
      child.once('exit', () => { if (launchedProcess === child) launchedProcess = undefined; });
    });
  };

  let starting;
  async function ensureHost() {
    starting ??= (async () => {
      if (await ready().catch(() => false)) return;
      if (executable && !(await hasConfiguredExecutable(executable))) {
        throw Object.assign(Error('MultiTool.exe отсутствует по настроенному пути'), { code: 'GIGACOWORK_MISSING' });
      }
      await launch();
      const deadline = Date.now() + 35000;
      while (Date.now() < deadline) {
        if (await ready().catch(() => false)) return;
        await delay(500);
      }
      throw Error('GigaCowork запустился, но AI Assistant Host не ответил. Проверьте настройку Host в GigaCowork и повторите.');
    })().finally(() => { starting = undefined; });
    await starting;
  }

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (req.headers.host !== `127.0.0.1:${server.address().port}` || ![undefined, 'null', 'file://'].includes(origin)) return send(403);
    if (req.url !== '/start') return send(404);
    if (origin !== undefined) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'X-R7-Launch');
      return send(204);
    }
    if (req.method !== 'POST' || req.headers['x-r7-launch'] !== '1') return send(405);
    if (!(await authorize(req.socket).catch(() => false))) return send(403, { error: 'Запуск доступен из Р7-Офис.' });
    try { await ensureHost(); return send(200, { ok: true }); }
    catch (error) {
      if (error.code === 'GIGACOWORK_MISSING') {
        return send(503, {
          code: error.code,
          error: 'Для этой функции установите GigaCowork. Если приложение уже установлено, обновите путь к MultiTool в настройке помощника запуска.'
        });
      }
      return send(503, { error: error.code ? 'Не удалось запустить GigaCowork. Проверьте путь к MultiTool.' : error.message });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const executable = process.argv[2];
  if (process.platform !== 'win32' || !executable || !isAbsolute(executable) || basename(executable).toLowerCase() !== 'multitool.exe') {
    throw Error('Укажите полный путь к MultiTool.exe в Windows.');
  }
  await startLauncher({ executable });
}
