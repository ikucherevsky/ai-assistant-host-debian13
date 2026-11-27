import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { start } from '../server/main.mjs';
import { createHostHooks } from '../server/host-tools.mjs';
import { pathToFileURL } from 'node:url';

const testPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nO0AAAAASUVORK5CYII=';
export async function startWebFixture({ port = 47849, code = randomBytes(18).toString('hex') } = {}) {
  const app = await start({ port, code, allowCodePair: true, qaWeb: true });
  const sessionID = 'local-fixture';
  let hooks;
  const execute = async (tool, args = {}) => {
    const result = JSON.parse(await hooks.tool[tool].execute(args, { sessionID }));
    if (result.ok === false || result.error) throw Error(result.error);
    return result;
  };
  function fixture(task) {
    if (task.scenario === 'questions') return { kind: 'text', text: 'Тестовый ответ: в детском зале забрали 8 книг.' };
    if (task.scenario === 'style') return { kind: 'text', text: 'Тестовый вариант: ' + task.text };
    if (task.scenario === 'image') return { kind: 'image', data: testPng };
    if (task.scenario === 'presentation') return { kind: 'slides', slides: [{ title: 'Книжный обмен', bullets: ['Принесли 30 книг', 'Забрали 22 книги'] }] };
    if (task.scenario === 'format') return { kind: 'formatted', blocks: task.formatting.sourceBlocks, profile: { body: { size: 14 } } };
    return { kind: 'text', text: 'Тестовый вывод: участники обменялись книгами в районной библиотеке.' };
  }
  try {
    hooks = await createHostHooks({
      directory: join(homedir(), '.config'),
      client: { session: { async promptAsync() {
        const task = await execute('r7_ai_host_get_task');
        await execute('r7_ai_host_submit_result', { taskId: task.id, result: fixture(task) });
        return { response: { ok: true } };
      } } }
    }, () => app);
    await execute('r7_ai_host_listen');
  } catch (error) {
    await hooks?.dispose();
    await app.close();
    throw error;
  }
  return { url: app.url, code, async close() { await hooks.dispose(); await app.close(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.R7_QA_PORT ?? 47849);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Некорректный R7_QA_PORT');
  const app = await startWebFixture({ port });
  console.log('Тестовый стенд MCP без внешней модели: ' + app.url);
  console.log('Код подключения: ' + app.code);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void app.close(); });
}
