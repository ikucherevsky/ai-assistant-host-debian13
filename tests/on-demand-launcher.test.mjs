import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startLauncher } from '../server/on-demand-launcher.mjs';

test('launcher rejects external clients and shares one cold start across panels', async () => {
  let authorized = false;
  let launches = 0;
  let healthy = false;
  const server = await startLauncher({
    port: 0,
    authorize: async () => authorized,
    launch: async () => { launches++; await delay(50); healthy = true; },
    ready: async () => healthy
  });
  try {
    const url = `http://127.0.0.1:${server.address().port}/start`;
    const request = extraHeaders => fetch(url, {
      method: 'POST', headers: { 'X-R7-Launch': '1', ...extraHeaders }
    });
    assert.equal((await request()).status, 403);
    authorized = true;
    assert.equal((await request({ Origin: 'https://example.com' })).status, 403);
    assert.equal((await fetch(url)).status, 405);
    assert.equal(launches, 0);
    const responses = await Promise.all([request({ Origin: 'null' }), request()]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    assert.equal(launches, 1);
    assert.equal((await request()).status, 200);
    assert.equal(launches, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
