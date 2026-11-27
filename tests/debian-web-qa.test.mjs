import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { startWebFixture } from '../scripts/start-web-qa.mjs';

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
      scenario: 'questions', scope: 'document', text: 'В детском зале забрали 8 книг.', prompt: 'Сколько?'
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
    assert.match(task.result.text, /8 книг/);
    const exported = await fetch(taskPath + '/export', { headers });
    assert.equal(exported.status, 200);
    assert.equal(Buffer.from(await exported.arrayBuffer()).subarray(0, 2).toString(), 'PK');
    assert.equal((await fetch(taskPath)).status, 401);
    assert.equal((await fetch(fixture.url + '/mcp', { headers })).status, 403);
  } finally {
    await fixture.close();
  }
});
