import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { start } from '../server/main.mjs';
import { createHostHooks } from '../server/host-tools.mjs';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';

const bookCount = new Intl.PluralRules('ru');
const bookForms = { one: 'книгу', few: 'книги', many: 'книг', other: 'книг' };
const books = count => count + ' ' + bookForms[bookCount.select(Number(count))];

export async function startWebFixture({ port = 47849, code = randomBytes(18).toString('hex') } = {}) {
  const testPng = 'data:image/png;base64,' + (await readFile(new URL('fixtures/book.png', import.meta.url))).toString('base64');
  const app = await start({ port, code, allowCodePair: true, qaWeb: true });
  const sessionID = 'local-fixture';
  let hooks;
  const execute = async (tool, args = {}) => {
    const result = JSON.parse(await hooks.tool[tool].execute(args, { sessionID }));
    if (result.ok === false || result.error) throw Error(result.error);
    return result;
  };
  function fixture(task) {
    if (task.scenario === 'questions') {
      const brought = task.text.match(/принесли\s+(\d+)\s+книг/i)?.[1];
      const taken = task.text.match(/забрали\s+(\d+)/i)?.[1];
      const children = task.text.match(/(?:в детском зале забрали\s+(\d+)|(\d+)\s+книг\S*\s+забрали в детском зале)/i);
      const childCount = children?.[1] ?? children?.[2];
      let answer = 'Для этого вопроса используйте режим GigaCowork.';
      if (/детск/i.test(task.prompt) && childCount) answer = 'В детском зале забрали ' + books(childCount) + '.';
      else if (/принес|принёс/i.test(task.prompt) && brought) answer = 'Участники принесли ' + books(brought) + '.';
      else if (/забрал/i.test(task.prompt) && taken) answer = 'Участники забрали ' + books(taken) + '.';
      else if (/сколько всего/i.test(task.prompt) && brought && taken) answer = 'Принесли ' + books(brought) + ', забрали ' + books(taken) + '.';
      return { kind: 'text', text: 'Тестовый режим. ' + answer };
    }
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
