import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { startWebFixture } from './start-web-qa.mjs';
import { checkEditorPreviews } from './cdp-editor-previews.mjs';

async function until(check) {
  for (let i = 0; i < 120; i++) {
    const result = await check();
    if (result) return result;
    await wait(100);
  }
  throw Error('Превышено время ожидания CDP');
}

const app = await startWebFixture({ port: 0 });
let endpoint = process.env.R7_CDP_URL;
let profile, browser, target, socket;
try {
  if (!endpoint) {
    profile = await mkdtemp(join(tmpdir(), 'r7-cdp-'));
    browser = spawn(process.env.CHROMIUM ?? 'chromium', [
      '--headless', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
      // The isolated CI container runs as root and opens only the fixture on loopback.
      ...(process.env.R7_QA_CI_CONTAINER === '1' ? ['--no-sandbox'] : []),
      '--no-first-run', '--user-data-dir=' + profile, 'about:blank'
    ], { stdio: 'ignore', windowsHide: true });
    const exited = new Promise(resolve => {
      browser.once('error', error => resolve(error));
      browser.once('exit', code => resolve(Error('Chromium завершился: ' + code)));
    });
    const port = await Promise.race([
      until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0]),
      exited.then(error => { throw error; })
    ]);
    endpoint = 'http://127.0.0.1:' + port;
  }
  target = await (await fetch(endpoint + '/json/new?' + app.url + '/', { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let next = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
  };
  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timeout = setTimeout(() => { pending.delete(id); reject(Error(method + ' timed out')); }, 8000);
      pending.set(id, message => {
        clearTimeout(timeout);
        pending.delete(id);
        if (message.error) reject(Error(message.error.message));
        else resolve(message.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  await until(() => evaluate("Boolean(document.querySelector('#pair')?.onclick)"));
  await until(() => evaluate("document.querySelector('.app-icon')?.naturalWidth === 64"));
  await evaluate(`document.querySelector('#code').value=${JSON.stringify(app.code)};document.querySelector('#pair').click()`);
  await until(() => evaluate("!document.querySelector('#send').disabled"));
  assert.match(await evaluate("document.querySelector('#mode').textContent"), /Автономный режим/);
  assert.match(await evaluate("document.querySelector('#connection').textContent"), /Тестовый обработчик готов/);
  const waitForResult = () => until(() => evaluate("!document.querySelector('#send').disabled && !document.querySelector('#output').hidden"));
  for (const [scenario, text] of [['questions','8 книг'],['summary','районной библиотеке'],['style','Тестовый вариант'],['presentation','Книжный обмен'],['format','14'],['image',null]]) {
    await evaluate(`(() => {
      const choice=document.querySelector('#scenario');
      choice.value=${JSON.stringify(scenario)};
      choice.dispatchEvent(new Event('change'));
      document.querySelector('#send').click();
    })()`);
    await waitForResult();
    if (text) assert.ok((await evaluate("document.querySelector('#result').textContent")).includes(text), scenario);
    else {
      await evaluate("document.querySelector('#image').decode()");
      assert.deepEqual(await evaluate("[document.querySelector('#image').naturalWidth, document.querySelector('#image').naturalHeight]"), [640, 360]);
      await until(() => evaluate("document.querySelector('#imageInfo').textContent.includes('640 × 360')"));
    }
    assert.equal(await evaluate("document.querySelector('#compare').hidden"), scenario !== 'style');
    if (scenario === 'questions') {
      await evaluate("document.querySelector('#prompt').value='Сколько всего было книг?';document.querySelector('#send').click()");
      await waitForResult();
      assert.match(await evaluate("document.querySelector('#result').textContent"), /Принесли 30 книг, забрали 22/);
    }
    if (scenario === 'style') {
      const cells = await evaluate("document.querySelector('#compare').click();document.querySelectorAll('.ai-compare-cell').length");
      assert.ok(cells > 2);
      const filtered = await evaluate("document.querySelector('#onlyChanges').click();document.querySelectorAll('.ai-compare-cell').length");
      assert.ok(filtered > 0 && filtered < cells);
    }
  }
  const previousImage = await evaluate("document.querySelector('#image').src");
  await evaluate(`(() => {
    const realFetch = window.fetch;
    const task = { id: 'image-quota-test', scenario: 'image', state: 'queued' };
    const error = 'Исчерпан суточный лимит в 40 генераций (429). Лимит обновится 28 ноября в 00:00 по Москве.';
    window.fetch = (path, options) => {
      if (path === '/tasks' && options?.method === 'POST') return Promise.resolve(Response.json(task));
      if (path === '/tasks/' + task.id) return Promise.resolve(Response.json({ ...task, state: 'failed', error }));
      return realFetch(path, options);
    };
    document.querySelector('#prompt').value = 'Зелёная книга';
    document.querySelector('#send').click();
  })()`);
  await until(() => evaluate("document.querySelector('#status').textContent.includes('суточный лимит')"));
  assert.match(await evaluate("document.querySelector('#status').textContent"), /28 ноября в 00:00 по Москве.*Описание сохранено/);
  assert.equal(await evaluate("document.querySelector('#prompt').value"), 'Зелёная книга');
  assert.equal(await evaluate("document.querySelector('#output').hidden"), false);
  assert.equal(await evaluate("document.querySelector('#image').src"), previousImage);
  console.log('CDP: web → HTTP Host → MCP → web, 6 сценариев.');
  await checkEditorPreviews({ call, evaluate, until });
} finally {
  socket?.close();
  if (target) await fetch(endpoint + '/json/close/' + target.id).catch(() => {});
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const exit = once(browser, 'exit');
    browser.kill();
    await exit;
  }
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  await app.close();
}
