import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { startWebFixture } from '../scripts/start-web-qa.mjs';
import { createDebianQaPlugin } from '../server/debian-qa-plugin.mjs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';

test('web QA requires a secret, completes a real MCP round trip and exports DOCX', async () => {
  const fixture = await startWebFixture({ port: 0 });
  try {
    const homepage = await fetch(fixture.url);
    assert.equal(homepage.status, 200);
    assert.match(homepage.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const pair = (code, origin = fixture.url) => fetch(fixture.url + '/pair', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, panelId: randomUUID(), title: 'Debian QA' })
    });
    assert.equal((await pair(fixture.code, 'https://example.com')).status, 403);
    assert.equal((await pair('invalid')).status, 401);
    const response = await pair(fixture.code);
    assert.equal(response.status, 200);
    const session = await response.json();
    assert.ok(session.pluginToken);
    assert.equal(session.mcpToken, undefined);
    const headers = { Authorization: 'Bearer ' + session.pluginToken, Origin: fixture.url, 'Content-Type': 'application/json' };
    const post = await fetch(fixture.url + '/tasks', { method: 'POST', headers, body: JSON.stringify({
      scenario: 'questions', scope: 'document', text: 'В детском зале забрали 3 книги.', prompt: 'Сколько книг забрали в детском зале?'
    }) });
    assert.equal(post.status, 200);
    const { id } = await post.json();
    const taskPath = fixture.url + '/tasks/' + id;
    let task;
    for (let i = 0; i < 70; i++) {
      task = await (await fetch(taskPath, { headers })).json();
      if (task.state === 'ready') break;
      await wait(100);
    }
    assert.equal(task.state, 'ready');
    assert.match(task.result.text, /3 книг/);
    const exported = await fetch(taskPath + '/export', { headers });
    assert.equal(exported.status, 200);
    assert.equal(Buffer.from(await exported.arrayBuffer()).subarray(0, 2).toString(), 'PK');
    assert.equal((await fetch(taskPath)).status, 401);
    assert.equal((await fetch(fixture.url + '/mcp', { headers })).status, 403);
  } finally {
    await fixture.close();
  }
});

test('Debian plugin entry opens a service session and delivers the result automatically', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'debian-host-test-'));
  const codeFile = join(directory, 'qa-code'), code = randomUUID();
  const model = { providerID: 'deepseek', modelID: 'deepseek-v4.1-flash' };
  await writeFile(codeFile, code, { mode: 0o600 });
  await writeFile(join(directory, 'host-model.json'), JSON.stringify(model));
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const url = 'http://127.0.0.1:' + port;
  let hooks, created = 0, failNext = true;
  const requestedModels = [];
  const sessionID = 'automatic-debian-test';
  try {
    hooks = await createDebianQaPlugin({ codeFile, port }).server({ directory, client: { session: {
      async create() { created++; return { data: { id: sessionID } }; },
      async promptAsync({ body }) {
        requestedModels.push(body.model);
        if (failNext) {
          failNext = false;
          await hooks.event({ event: { type: 'session.error', properties: {
            sessionID, error: { name: 'UnknownError', data: { message: '{"error":{"code":"billing_not_active"}}' } }
          } } });
          return { response: { ok: true } };
        }
        const task = JSON.parse(await hooks.tool.r7_ai_host_get_task.execute({}, { sessionID }));
        const receipt = JSON.parse(await hooks.tool.r7_ai_host_submit_result.execute({
          taskId: task.id, result: { kind: 'text', text: 'Из детского зала забрали 8 книг.' }
        }, { sessionID }));
        assert.equal(receipt.delivered, true);
        return { response: { ok: true } };
      }
    } } });
    const headers = { Origin: url, 'Content-Type': 'application/json' };
    const response = await fetch(url + '/pair', { method: 'POST', headers, body: JSON.stringify({ code, panelId: randomUUID(), title: 'Debian' }) });
    const { pluginToken } = await response.json();
    assert.ok(pluginToken);
    headers.Authorization = 'Bearer ' + pluginToken;
    async function runTask(){
      const post = await fetch(url + '/tasks', { method: 'POST', headers, body: JSON.stringify({
        scenario: 'questions', scope: 'document', text: 'Детский зал: 8 книг.', prompt: 'Сколько?'
      }) });
      assert.equal(post.status, 200);
      const { id } = await post.json();
      for (let i = 0; i < 70; i++) {
        const task = await (await fetch(url + '/tasks/' + id, { headers })).json();
        if (['ready','failed'].includes(task.state)) return task;
        await wait(100);
      }
      assert.fail('Задача не завершилась');
    }
    const failed = await runTask();
    assert.equal(failed.state, 'failed');
    assert.match(failed.error, /биллинг не активен/);
    const task = await runTask();
    assert.equal(task.state, 'ready');
    assert.equal(created, 1);
    assert.deepEqual(requestedModels, [model, model]);
    assert.match(task.result.text, /8 книг/);
  } finally {
    await hooks?.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});
