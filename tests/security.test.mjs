import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readAgentImage } from '../server/agent-image.mjs';
import { Store } from '../server/store.mjs';
import { start } from '../server/main.mjs';

test('файлы агента ограничены корнем, форматом и размером', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'r7-agent-image-'));
  try {
    const root = join(fixture, 'workspace');
    const outside = join(fixture, 'outside');
    await Promise.all([mkdir(root), mkdir(outside)]);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nO0AAAAASUVORK5CYII=', 'base64');
    await Promise.all([
      writeFile(join(root, 'valid.png'), png),
      writeFile(join(root, 'fake.jpg'), png),
      writeFile(join(root, 'big.png'), Buffer.alloc(6_000_001)),
      writeFile(join(outside, 'private.png'), png)
    ]);
    assert.match(await readAgentImage('valid.png', root), /^data:image\/png;base64,/);
    await assert.rejects(readAgentImage('valid.exe', root), /PNG и JPEG/);
    await assert.rejects(readAgentImage('fake.jpg', root), /формату/);
    await assert.rejects(readAgentImage('big.png', root), /6 МБ/);
    await assert.rejects(readAgentImage('../outside/private.png', root), /вне разрешённого каталога/);
    await symlink(outside, join(root, 'alias'), 'junction');
    await assert.rejects(readAgentImage('alias/private.png', root), /вне разрешённого каталога/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test('очистка удаляет задачи и закрывает истёкшие сессии', () => {
  let now = 0;
  const store = new Store({ now: () => now, ttl: 20, taskTtl: 10 });
  const session = store.pair({ panelId: randomUUID(), title: 'Тест' });
  store.task(session, { scenario: 'summary', scope: 'document', text: 'Тест' });
  now = 11;
  store.sweep();
  assert.equal(session.tasks.length, 0);
  now = 21;
  store.sweep();
  assert.equal(store.sessions.size, 0);
  assert.throws(() => store.auth(session.pluginToken, 'plugin'), { status: 401 });
});

test('HTTP Host отклоняет браузерный Origin для MCP и закрывает health от MCP-токена', async () => {
  const app = await start({ port: 0 });
  try {
    const session = app.store.pair({ panelId: randomUUID(), title: 'Тест' });
    const auth = { Authorization: 'Bearer ' + session.mcpToken };
    assert.equal((await fetch(app.url + '/mcp', { method: 'POST', headers: { ...auth, Origin: 'null' } })).status, 403);
    assert.equal((await fetch(app.url + '/health', { headers: auth })).status, 403);
    assert.equal((await fetch(app.url + '/health')).status, 200);
  } finally {
    await app.close();
  }
});
