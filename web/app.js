(() => {
  const $ = id => document.getElementById(id);
  const panelId = crypto.randomUUID();
  let session, task, heartbeat, pollTimer, busy = false;
  let comparison, previousImage;
  const active = () => ['queued', 'working'].includes(task?.state);

  async function request(path, method = 'GET', payload) {
    const headers = session ? { Authorization: 'Bearer ' + session.pluginToken } : {};
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(path, { method, headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error((await response.json().catch(() => ({}))).error || 'HTTP ' + response.status);
    return response;
  }
  const json = async (...args) => (await request(...args)).json();
  async function checkConnection(current) {
    const { mode, coworkReady } = await json('/heartbeat', 'POST', {});
    if (session !== current) return;
    $('mode').textContent = mode === 'fixture'
      ? 'Автономный режим. Ответы и изображение заготовлены для проверки стенда.'
      : 'GigaCowork. Запросы обрабатываются в рабочей области с настроенной моделью.';
    $('connection').textContent = mode === 'fixture'
      ? (coworkReady ? 'Тестовый обработчик готов' : 'Host подключён · ожидание тестового обработчика')
      : (coworkReady ? 'Host подключён · GigaCowork принимает задачи' : 'Host подключён · ожидание GigaCowork');
  }
  function render() {
    $('pair').disabled = busy || active();
    $('send').disabled = !session || busy || active();
    $('cancel').hidden = !active();
    $('cancel').disabled = busy;
    $('output').hidden = task?.state !== 'ready';
  }
  function action(id, run) {
    $(id).onclick = async () => {
      if (busy) return;
      busy = true;
      render();
      try { await run(); }
      catch (error) { $('status').textContent = error.message; }
      finally { busy = false; render(); }
    };
  }
  async function poll() {
    const id = task?.id;
    if (!id || !active()) return;
    try {
      const update = await json('/tasks/' + id);
      if (task?.id !== id || !active()) return;
      task = update;
      if (task.state === 'ready') {
        previousImage = undefined;
        const result = task.result;
        $('compare').hidden = task.scenario !== 'style' || result.kind !== 'text' || !task.text?.trim();
        $('status').textContent = 'Готово.';
        $('image').hidden = result.kind !== 'image';
        $('imageInfo').hidden = result.kind !== 'image';
        if (result.kind === 'image') $('image').src = result.data;
        else $('image').removeAttribute('src');
        $('result').textContent = result.kind === 'slides'
          ? result.slides.map(slide => [slide.title, ...slide.bullets.map(line => '• ' + line)].join('\n')).join('\n\n')
          : result.kind === 'formatted' ? AIFormat.text(result.blocks) + '\n\nКегль основного текста: ' + result.profile.body.size
          : result.text || '';
      } else if (task.state === 'failed' && task.scenario === 'image') {
        $('status').textContent = (task.error || 'Генерация завершилась ошибкой.') + ' Описание сохранено.';
        if (previousImage) {
          task = previousImage;
          previousImage = undefined;
        }
      } else {
        $('status').textContent = task.error || ({ queued: 'В очереди', working: 'В работе', cancelled: 'Отменено' })[task.state] || task.state;
      }
    } catch (error) { $('status').textContent = error.message; }
    render();
    if (active()) pollTimer = setTimeout(poll, 900);
  }
  action('pair', async () => {
    clearInterval(heartbeat);
    if (session) await json('/session', 'DELETE').catch(() => {});
    session = undefined;
    task = undefined;
    previousImage = undefined;
    $('connection').textContent = 'Нет подключения';
    $('mode').textContent = 'Подключитесь, чтобы узнать режим обработки запросов.';
    session = await json('/pair', 'POST', { code: $('code').value.trim(), panelId, title: 'Тест AI Assistant' });
    $('code').value = '';
    $('status').textContent = '';
    const current = session;
    async function updateConnection() {
      try { await checkConnection(current); }
      catch (error) {
        if (session !== current) return;
        clearInterval(heartbeat);
        clearTimeout(pollTimer);
        session = undefined;
        task = undefined;
        $('connection').textContent = 'Связь потеряна';
        $('status').textContent = error.message;
        render();
      }
    }
    await updateConnection();
    if (session === current) heartbeat = setInterval(updateConnection, 3000);
  });
  action('send', async () => {
    const scenario = $('scenario').value;
    const text = scenario === 'image' ? '' : $('source').value.trim();
    const prompt = $('prompt').value.trim();
    const payload = { scenario, scope: 'document', text, prompt, style: 'friendly' };
    if (scenario === 'format') {
      payload.formatting = { profile: AIFormat.profile(), sourceBlocks: [{ type: 'paragraph', text }], protectedIds: [], allowStructure: false };
    }
    const queued = await json('/tasks', 'POST', payload);
    previousImage = scenario === 'image' && task?.state === 'ready' && task.result.kind === 'image' ? task : undefined;
    task = queued;
    comparison = undefined;
    $('comparison').hidden = true;
    $('onlyChanges').checked = false;
    $('compare').setAttribute('aria-expanded', 'false');
    render();
    $('status').textContent = 'Задача отправлена.';
    pollTimer = setTimeout(poll, 150);
  });
  action('cancel', async () => {
    task = await json('/tasks/' + task.id + '/cancel', 'POST', {});
    clearTimeout(pollTimer);
    $('status').textContent = 'Отменено.';
  });
  action('download', async () => {
    const response = await request('/tasks/' + task.id + '/export');
    const kind = task.result.kind;
    const extension = kind === 'slides' ? 'pptx' : kind === 'image' ? (response.headers.get('Content-Type') === 'image/png' ? 'png' : 'jpg') : 'docx';
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Результат AI Assistant.' + extension;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
  function showComparison() {
    comparison ??= createPreviewComparison(task.text, task.result.text);
    $('comparisonGrid').replaceChildren(renderPreviewComparison(document, comparison, $('onlyChanges').checked));
  }
  $('compare').onclick = () => {
    const show = $('comparison').hidden;
    $('comparison').hidden = !show;
    $('compare').setAttribute('aria-expanded', String(show));
    if (show) showComparison();
  };
  $('onlyChanges').onchange = showComparison;
  $('image').onload = () => {
    const { naturalWidth, naturalHeight } = $('image');
    $('imageInfo').textContent = `${naturalWidth} × ${naturalHeight} пикс.` +
      (Math.min(naturalWidth, naturalHeight) < 64 ? ' Изображение слишком маленькое для полноценного просмотра.' : '');
  };
  $('image').onerror = () => {
    $('image').hidden = true;
    $('imageInfo').textContent = 'Браузер не смог открыть изображение. Скачайте файл для диагностики.';
  };
  $('scenario').addEventListener('change', () => {
    $('source').disabled = $('scenario').value === 'image';
    $('prompt').value = ({
      questions: 'Сколько книг забрали в детском зале?',
      image: 'Иллюстрация книжной полки без надписей.',
      format: 'Установи кегль основного текста 14 пт. Верни исходный текст без изменений.',
    })[$('scenario').value] || '';
  });
  window.addEventListener('pagehide', () => {
    if (session) fetch('/session', { method: 'DELETE', keepalive: true, headers: { Authorization: 'Bearer ' + session.pluginToken } }).catch(() => {});
  });
})();
