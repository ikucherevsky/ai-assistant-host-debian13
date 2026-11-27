(() => {
  const $ = id => document.getElementById(id);
  const base = 'http://127.0.0.1:47847';
  const panelId = crypto.randomUUID();
  let session, task, target, baseline, timer, heartbeat;
  let imageSourceTaskId;
  let scenario = 'format', busy = false, lockedResult = false;

  const status = (message, error = false) => {
    $('status').textContent = message;
    $('status').classList.toggle('error', error);
  };
  const active = () => ['queued', 'working'].includes(task?.state);
  async function api(path, method = 'GET', payload) {
    const headers = session ? { Authorization: 'Bearer ' + session.pluginToken } : {};
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(20000) }).catch(() => {
      throw Object.assign(Error('Связь с AI Assistant недоступна.'), { hostUnavailable: true });
    });
    const value = await response.json();
    if (!response.ok) throw Object.assign(Error(value.error || 'Host отклонил запрос.'), { status: response.status });
    return value;
  }
  function render() {
    const ready = task?.state === 'ready' || task?.state === 'applied';
    $('send').disabled = busy || active() || !$('prompt').value.trim();
    $('pair').disabled = busy || active();
    $('cancel').hidden = !active();
    $('cancel').disabled = busy;
    $('resultPanel').hidden = !ready;
    $('refine').hidden = !ready || task?.result?.kind !== 'image';
    $('refine').disabled = busy;
    $('actionDock').hidden = !ready;
    $('insert').disabled = busy || lockedResult || task?.state !== 'ready';
    $('insert').textContent = scenario === 'image' ? 'Вставить' : 'Применить';
    $('prompt').disabled = active();
    $('scope').disabled = active();
    $('ratio').disabled = active();
  }
  function select(name) {
    if (busy || active() || scenario === name) return;
    scenario = name; task = undefined; imageSourceTaskId = undefined;
    for (const button of document.querySelectorAll('[data-scenario]')) {
      const selected = button.dataset.scenario === name;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    const image = name === 'image';
    $('heading').textContent = image ? 'Генерация изображения' : 'Форматирование текста';
    $('hint').textContent = image ? 'Опишите иллюстрацию для текущего слайда.' : 'Опишите, как оформить текст в выделении или во всей презентации.';
    $('promptLabel').textContent = image ? 'Опишите, что нужно сгенерировать' : 'Как оформить текст';
    $('prompt').value = '';
    $('scopeLabel').hidden = image;
    $('ratioLabel').hidden = !image;
    status(session ? 'Готово к запуску.' : 'Подключение начнётся при первом запуске.');
    render();
  }
  const action = (id, fn) => $(id).addEventListener('click', async () => {
    busy = true; render();
    try { await fn(); }
    catch (error) { status(error.message || 'Операция не выполнена.', true); }
    finally { busy = false; render(); }
  });
  function profileChanges({ result, bodyFields }) {
    const changes = {};
    for (const name of (target.scope === 'selection' ? ['font','size','color'] : ['font','size','color','align'])) {
      if (bodyFields ? bodyFields.includes(name) : result.profile.body[name] !== baseline.body[name]) {
        changes[name] = result.profile.body[name];
      }
    }
    return changes;
  }
  async function poll() {
    if (!active()) return;
    const id = task.id;
    try {
      const updated = await api('/tasks/' + id);
      if (task?.id !== id || task.state === 'cancelled') return;
      task = updated;
      if (task.state === 'ready') {
        const image = task.result.kind === 'image';
        $('imagePreview').hidden = !image;
        if (image) $('imagePreview').src = task.result.data;
        else $('imagePreview').removeAttribute('src');
        const names = { font:'Шрифт', size:'Кегль', color:'Цвет', align:'Выравнивание' };
        $('result').textContent = image ? 'Изображение готово.' :
          Object.entries(profileChanges(task)).map(([key, value]) => names[key] + ' — ' + value).join('\n') ||
          'В ответе нет поддерживаемых изменений.';
        status('Проверьте результат перед применением.');
      } else if (task.state === 'failed') status(task.error || 'Задача завершилась ошибкой.', true);
      else if (active()) status(task.progress?.at(-1)?.message || 'GigaCowork обрабатывает запрос.');
    } catch (error) { status(error.message, true); }
    render();
    if (active()) timer = setTimeout(poll, 1200);
  }
  async function pair() {
    clearInterval(heartbeat);
    $('connection').textContent = 'Подключение…';
    if (session) await api('/session', 'DELETE').catch(() => {});
    session = undefined;
    task = undefined;
    imageSourceTaskId = undefined;
    session = await api('/pair', 'POST', { panelId, title: 'Презентация Р7' });
    $('pair').textContent = 'Переподключить';
    const check = async () => {
      const alive = await api('/heartbeat', 'POST', {});
      $('connection').textContent = alive.coworkReady ? 'GigaCowork готов' : 'Подключено · ожидается принимающий чат';
    };
    await check().catch(error => { session = undefined; throw error; });
    heartbeat = setInterval(() => check().catch(error => {
      session = undefined; clearInterval(heartbeat); status(error.message, true);
    }), 5000);
    status('Презентация подключена.');
  }
  action('pair', pair);
  action('send', async () => {
    const prompt = $('prompt').value.trim();
    const scope = scenario === 'format' ? $('scope').value : 'document';
    target = { ...await presentationCommand({ action: scenario === 'format' ? 'capture' : 'target', scope }), scope };
    const text = scenario === 'image' ? '' : scope === 'selection' ? target.selectedText : target.text;
    if (scenario === 'format' && !text.trim()) throw Error('В выбранной области нет текста.');
    if (session) await api('/heartbeat', 'POST', {}).catch(error => {
      if (!error.hostUnavailable && error.status !== 401) throw error;
      clearInterval(heartbeat);
      session = undefined;
    });
    if (!session) await connectAIHost(pair, status);
    const payload = { scenario, scope, text, prompt };
    if (scenario === 'image') {
      payload.prompt += '\nПропорции: ' + $('ratio').value + '.';
      if (imageSourceTaskId) payload.imageSourceTaskId = imageSourceTaskId;
    } else {
      baseline = AIFormat.profile();
      payload.formatting = { profile: baseline, sourceBlocks: [{ type: 'paragraph', text }],
        protectedIds: [], allowStructure: false, purpose: 'style', applyMargins: false, presentation: true };
      payload.prompt += '\nМеняй только необходимые параметры profile.body. Поддерживаются font, size в пунктах, color в HEX' +
        (scope === 'document' ? ' и align' : '') + '. Верни blocks из sourceBlocks дословно.';
    }
    task = await api('/tasks', 'POST', payload);
    imageSourceTaskId = undefined;
    lockedResult = false;
    if (scenario === 'image') $('promptLabel').textContent = 'Опишите, что нужно сгенерировать';
    status('Задача отправлена в GigaCowork.');
    timer = setTimeout(poll, 200);
  });
  action('refine', () => {
    imageSourceTaskId = task.id;
    $('promptLabel').textContent = 'Что изменить в изображении';
    $('prompt').value = '';
    $('prompt').focus();
    status('Введите уточнение для текущего изображения.');
  });
  action('cancel', async () => {
    task = await api('/tasks/' + task.id + '/cancel', 'POST', {});
    clearTimeout(timer);
    status('Задача отменена.');
  });
  action('insert', async () => {
    let request;
    if (scenario === 'format') request = { ...target, action: 'format', changes: profileChanges(task) };
    else {
      const preview = new Image();
      preview.src = task.result.data;
      await preview.decode();
      request = { ...target, action: 'image', data: task.result.data, width: preview.naturalWidth, height: preview.naturalHeight };
    }
    lockedResult = true;
    try { await presentationCommand(request, true); }
    catch (error) {
      lockedResult = !error.noMutation;
      throw error;
    }
    task.state = 'applied';
    status('Результат применён. Ctrl+Z — отменить.');
    await api('/tasks/' + task.id + '/applied', 'POST', {}).catch(() => {});
  });
  for (const button of document.querySelectorAll('[data-scenario]')) button.onclick = () => select(button.dataset.scenario);
  $('prompt').addEventListener('input', render);
  Asc.plugin.init = async () => {
    try {
      const info = await presentationCommand({ action: 'inspect' });
      if (info.selectedText) $('scope').value = 'selection';
      window.__PRESENTATION_PANEL_READY__ = true;
    } catch (error) { status(error.message, true); }
    render();
  };
  Asc.plugin.button = () => Asc.plugin.executeCommand('close', '');
  window.addEventListener('pagehide', () => {
    clearTimeout(timer); clearInterval(heartbeat);
    if (session) fetch(base + '/session', { method: 'DELETE', keepalive: true,
      headers: { Authorization: 'Bearer ' + session.pluginToken } }).catch(() => {});
  });
})();
