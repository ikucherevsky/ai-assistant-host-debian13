(() => {
  const $ = id => document.getElementById(id);
  const base = 'http://127.0.0.1:47847';
  const panelId = crypto.randomUUID();
  let session, task, target, baseline, timer, heartbeat;
  let imageHistory = [], refining = false, previousImage, missingTarget = false;
  let selectedArea, placingArea = false;
  const drafts = new Map(), results = new Map();
  let scenario = 'format', busy = false, lockedResult = false, viewingHistory = false;

  const status = (message, error = false) => {
    $('statusMessage').textContent = message;
    $('status').classList.toggle('error', error);
  };
  const active = () => ['queued', 'working'].includes(task?.state);
  const notify = message => window.AIAssistantPanelLifetime?.notifyCollapsed?.(message);
  function taskStatus(message, error = false) {
    status(message,error);
    notify(message);
  }
  function refreshHistory() {
    const entries = AIRequestHistory.all();
    const list = $('requestHistory');
    $('historyControls').hidden = !entries.length;
    const signature = entries.map(entry => entry.task.id + ':' + entry.task.state).join('|');
    if (list.dataset.signature !== signature) {
      const placeholder = new Option('Выберите запрос для просмотра', '');
      list.replaceChildren(placeholder, ...entries.map(entry => {
        const option = document.createElement('option');
        option.value = entry.task.id;
        option.textContent = AIRequestHistory.label(entry);
        return option;
      }));
      list.dataset.signature = signature;
    }
    list.value = '';
    list.disabled = busy;
  }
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
    refreshHistory();
    if (window.AIAssistantPanelLifetime) window.AIAssistantPanelLifetime.working = active()||placingArea;
    const ready = task?.state === 'ready' || task?.state === 'applied';
    const image = scenario === 'image';
    const frameStage = placingArea ? 'Размещение на слайде' : ({
      queued: 'Запрос в очереди GigaCowork', working: 'Генерация изображения'
    })[task?.state] || 'Область выбрана';
    window.AIPresentationArea?.show(image && !refining ? selectedArea : undefined, active() || placingArea, frameStage);
    const empty = !$('prompt').value.trim();
    $('promptLabel').textContent = image
      ? (refining ? 'Что изменить в изображении' : 'Опишите, что нужно сгенерировать')
      : 'Напишите, как оформить текст';
    $('prompt').placeholder = image
      ? (refining ? 'Например, сделай книгу зелёной.' : 'Например, синяя книга на белом фоне.')
      : 'Например, установи кегль 18 пт и синий цвет.';
    const help = image && refining
      ? 'По исходному описанию и уточнениям будет создана новая картинка. Композиция может измениться.'
      : (!image && $('scope').value === 'selection' ? 'Выделите нужный текст на слайде перед запуском.' : '');
    $('promptHelp').textContent = help;
    $('promptHelp').hidden = !help;
    $('send').hidden = active();
    $('send').disabled = busy || active() || empty;
    $('pair').disabled = busy || active();
    $('cancel').hidden = !active();
    $('cancel').disabled = busy;
    $('resultPanel').hidden = !ready;
    $('refine').hidden = !image || !ready || !imageHistory.length || refining || missingTarget;
    $('refine').disabled = busy;
    $('newImage').hidden = !image || !refining || active();
    $('newImage').disabled = busy || active();
    $('slideAreaControls').hidden = !image || refining;
    $('chooseFirst').disabled = busy || active();
    $('chooseFirst').textContent = selectedArea ? 'Сбросить область' : 'Выбрать область';
    $('slideAreaStatus').hidden = !image || refining;
    $('slideAreaStatus').textContent = selectedArea
      ? 'Размер области ' + selectedArea.box.w.toFixed(1) + ' × ' + selectedArea.box.h.toFixed(1) + ' мм.'
      : 'Для вставки без рамки щёлкните по слайду и нажмите «Запустить». Если точка не выбрана, изображение появится в центре.';
    $('chooseReady').hidden = !image || task?.state !== 'ready' || !!target?.imageId;
    $('chooseReady').disabled = busy || lockedResult;
    $('previewOpen').hidden = !ready || !image;
    $('previewOpen').disabled = busy;
    $('formatPreviewOpen').hidden = !ready || image;
    $('formatPreviewOpen').disabled = busy;
    $('retarget').hidden = !ready || !missingTarget;
    $('retarget').disabled = busy;
    const canApply = ready && (task.state === 'ready' || (!image && viewingHistory));
    $('insert').hidden = !canApply || missingTarget;
    $('insert').disabled = busy || lockedResult || missingTarget || !canApply;
    $('insert').textContent = image
      ? (target?.imageId ? 'Заменить на слайде' : target?.box ? 'Вставить в область' : 'Вставить')
      : 'Применить';
    $('actionDock').hidden = ['insert','chooseReady','refine','retarget'].every(id => $(id).hidden);
    $('prompt').disabled = active();
    $('scope').disabled = active();
    const ratioLocked = busy || active() || !!selectedArea;
    $('ratio').disabled = ratioLocked;
    $('customRatios').hidden = !image || $('ratio').value !== 'custom';
    $('ratioWidth').disabled = $('ratioHeight').disabled = ratioLocked;
    for (const tab of document.querySelectorAll('[data-scenario]')) tab.disabled = busy || active();
  }
  function select(name) {
    if (busy || active() || scenario === name) return;
    drafts.set(scenario, { prompt: $('prompt').value, refining });
    results.set(scenario, { task, target, baseline, lockedResult, missingTarget, viewingHistory });
    scenario = name;
    ({ task, target, baseline, lockedResult = false, missingTarget = false, viewingHistory = false } = results.get(name) || {});
    refining = drafts.get(name)?.refining ?? false;
    for (const button of document.querySelectorAll('[data-scenario]')) {
      const selected = button.dataset.scenario === name;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    const image = name === 'image';
    $('heading').textContent = image ? 'Генерация изображения' : 'Форматирование текста';
    $('hint').textContent = image ? 'Опишите иллюстрацию для текущего слайда.' : 'Опишите, как оформить текст в выделении или во всей презентации.';
    $('prompt').value = drafts.get(name)?.prompt || '';
    $('prompt').dispatchEvent(new Event('input'));
    $('scopeLabel').hidden = image;
    $('ratioLabel').hidden = !image;
    AIRequestHistory.showTime(task?.id);
    if(task?.result) showResult();
    status(session ? 'Готово к запуску.' : 'Подключение начнётся при первом запуске.');
    render();
  }
  async function runAction(fn, submission = false) {
    if (busy) return;
    busy = true; render();
    try { await fn(); }
    catch (error) { (submission ? taskStatus : status)(error.message || 'Операция не выполнена.', true); }
    finally { busy = false; render(); }
  }
  const action = (id, fn) => $(id).addEventListener('click', () => runAction(fn,id==='send'));
  function profileChanges({ result, bodyFields }, scope = target.scope, sourceProfile = baseline) {
    if (result.presentationStyles) return result.presentationStyles;
    const changes = {};
    for (const name of (scope === 'selection' ? ['font','size','color'] : ['font','size','color','align'])) {
      if (bodyFields ? bodyFields.includes(name) : result.profile.body[name] !== sourceProfile?.body[name]) {
        changes[name] = result.profile.body[name];
      }
    }
    return { all: changes };
  }
  function showResult() {
    const image = task.result.kind === 'image';
    if (image) $('resultImage').src = task.result.data;
    else $('resultImage').removeAttribute('src');
  }
  function failure(message) {
    if (scenario === 'image' && /^Исчерпан суточный лимит/.test(message || '')) {
      return message + ' Описание сохранено.';
    }
    if (scenario === 'image' && /\b429\b|too many requests/i.test(message || '')) {
      if (/^провайдер модели/i.test(message)) return message + ' Описание сохранено.';
      if (/генератор|gigachat_image/i.test(message)) {
        return 'Генератор изображений вернул 429. Повторите позже. Описание сохранено.';
      }
      return 'Сервис ограничил число запросов (429). Повторите позже. Описание сохранено.';
    }
    return message || 'Задача завершилась ошибкой.';
  }
  function restorePreviousImage() {
    if (!previousImage) return;
    ({ task, target, lockedResult, missingTarget, imageHistory, viewingHistory } = previousImage);
    previousImage = undefined;
    showResult();
  }
  async function poll() {
    if (!active()) return;
    const id = task.id;
    try {
      const updated = await api('/tasks/' + id);
      if (task?.id !== id || task.state === 'cancelled') return;
      task = updated;
      if (AIRequestHistory.find(id)) AIRequestHistory.remember(task);
      if (task.state === 'ready') {
        previousImage=undefined;
        if (scenario === 'image') {
          refining = false;
          $('prompt').value = '';
          $('prompt').dispatchEvent(new Event('input'));
        }
        AITraffic.received(task);
        showResult();
        if (scenario === 'image') {
          placingArea = true;
          busy = true;
          render();
          try { await insert(); }
          catch (error) {
            status(error.message + ' Изображение доступно в результате.', true);
            notify(error.noMutation?'Изображение готово. Выберите место вставки.':'Проверьте результат вставки на слайде.');
          }
          finally {
            selectedArea = undefined;
            placingArea = false;
            busy = false;
            render();
          }
          return;
        }
        if(scenario==='format')requestAnimationFrame(()=>{
          const main=document.querySelector('main');main.scrollTop=main.scrollHeight;
        });
        taskStatus('Оформление готово.');
      } else if (task.state === 'failed') {
        AITraffic.failed(task);
        const message = failure(task.error);
        restorePreviousImage();
        taskStatus(message, true);
      } else if (task.state === 'cancelled') taskStatus('Задача отменена.');
      else if (active()) status(task.progress?.at(-1)?.message || 'GigaCowork обрабатывает запрос.');
    } catch (error) {
      if (task?.id !== id || task.state === 'cancelled' || (!session && task.state === 'failed')) return;
      if(error.status===401&&active()){ task.state='failed'; task.error=error.message; AIRequestHistory.remember(task); session=undefined; clearInterval(heartbeat); restorePreviousImage(); taskStatus(error.message,true); }
      else if(active())status(error.message,true);
      else taskStatus(error.message,true);
    }
    render();
    if (active()) timer = setTimeout(poll, 1200);
  }
  async function pair() {
    clearInterval(heartbeat);
    $('connection').textContent = 'Подключение…';
    if (session) await api('/session', 'DELETE').catch(() => {});
    session = undefined;
    session = await api('/pair', 'POST', { panelId, title: 'Презентация Р7' });
    $('pair').textContent = 'Переподключить';
    const check = async () => {
      const alive = await api('/heartbeat', 'POST', {});
      $('connection').textContent = alive.coworkReady ? 'GigaCowork готов' : 'Подключено · ожидается принимающий чат';
    };
    await check().catch(error => { session = undefined; throw error; });
    const current = session;
    heartbeat = setInterval(() => check().catch(error => {
      if (session !== current) return;
      if (error.status === 401) {
        if (active()) { task.state = 'failed'; task.error = error.message; AIRequestHistory.remember(task); notify(error.message); }
        session = undefined;
        restorePreviousImage();
        clearInterval(heartbeat);
        clearTimeout(timer);
        status(error.message, true);
        render();
      }
      $('connection').textContent = 'Связь с GigaCowork прервана';
    }), 5000);
    status('Презентация подключена.');
  }
  action('pair', pair);
  action('send', () => AIRequestHistory.measure(async () => {
    const prompt = $('prompt').value.trim();
    const settings = { scope: $('scope').value, ratio: $('ratio').value,
      ratioWidth: $('ratioWidth').value, ratioHeight: $('ratioHeight').value };
    let scope = scenario === 'format' ? settings.scope : 'document';
    const nextTarget = refining ? { ...target } : scenario === 'image' && selectedArea
      ? { ...selectedArea, scope }
      : { ...await presentationCommand({ action: scenario === 'format' ? 'capture' : 'target', scope }), scope };
    if (scope === 'auto') scope = nextTarget.scope = nextTarget.selectedText?.trim() ? 'selection' : 'document';
    const text = scenario === 'image' ? '' : scope === 'selection' ? nextTarget.selectedText : nextTarget.text;
    if (scenario === 'format' && !text.trim()) {
      throw Error(scope === 'selection'
        ? 'Выделите текст на слайде или выберите «Вся презентация».'
        : 'В презентации нет текста для оформления.');
    }
    const payload = { scenario, scope, text, prompt };
    let nextHistory;
    if (scenario === 'image') {
      nextHistory = refining ? [...imageHistory, prompt]
        : viewingHistory && imageHistory.length > 1 ? [...imageHistory.slice(0, -1), prompt] : [prompt];
      if (nextHistory.length > 1) {
        payload.prompt = 'Составь полное описание сцены из исходного описания и уточнений в порядке поступления. ' +
          'При противоречии применяй последнее уточнение, а остальные детали сохраняй. ' +
          'По итоговому описанию сгенерируй новое изображение обычным генератором.\n' +
          'Исходное описание (JSON): ' + JSON.stringify(nextHistory[0]) + '\n' +
          'Уточнения по порядку (JSON): ' + JSON.stringify(nextHistory.slice(1));
      }
      if (nextTarget.box) {
        const spec = AIImageLayout.request(nextTarget.box, nextTarget.box.w / nextTarget.box.h, 'выбранная рамка');
        payload.prompt += '\nРазмер области: ' + spec.widthPx + ' × ' + spec.heightPx +
          ' пикселей. Основные объекты размести ближе к центру, возможна обрезка краёв.';
      } else if (settings.ratio === 'custom') {
        const width = Number(settings.ratioWidth), height = Number(settings.ratioHeight);
        if (![width,height].every(value => Number.isFinite(value) && value >= 1 && value <= 1000)) {
          throw Error('Укажите доли ширины и высоты от 1 до 1000.');
        }
        nextTarget.customRatio = width / height;
        payload.prompt += '\nПропорции: ' + width + ':' + height + '.';
      } else {
        nextTarget.customRatio = undefined;
        payload.prompt += '\nПропорции: ' + settings.ratio + '.';
      }
      if (payload.prompt.length > 8000) {
        throw Error('Описание и уточнения слишком длинные. Сократите уточнение или начните новое изображение с полным описанием сцены.');
      }
    } else {
      payload.formatting = { profile: AIFormat.profile(), sourceBlocks: [{ type: 'paragraph', text }],
        protectedIds: [], allowStructure: false, purpose: 'style', applyMargins: false, presentation: true };
    }
    if (session) await api('/heartbeat', 'POST', {}).catch(error => {
      if (!error.hostUnavailable && error.status !== 401) throw error;
      clearInterval(heartbeat);
      session = undefined;
    });
    if (!session) await connectAIHost(pair, status);
    const queued = await api('/tasks', 'POST', payload);
    previousImage = scenario === 'image' && ['ready', 'applied'].includes(task?.state)
      ? { task, target, lockedResult, missingTarget, imageHistory, viewingHistory }
      : undefined;
    if (nextHistory) imageHistory = nextHistory;
    task = queued;
    AIRequestHistory.track(task);
    viewingHistory = false;
    target = nextTarget; baseline = payload.formatting?.profile; missingTarget = false;
    const parentEntry = refining && previousImage ? AIRequestHistory.find(previousImage.task.id) : undefined;
    AIRequestHistory.remember(task, undefined, undefined, undefined, {
      target, baseline, inheritedPlacement: parentEntry?.checkpoint?.placement || parentEntry?.checkpoint?.inheritedPlacement
    }, { prompt, imageHistory: nextHistory, ...settings });
    $('requestHistory').dataset.signature = '';
    AITraffic.sent(task);
    lockedResult = false;
    status('Задача отправлена в GigaCowork.');
    timer = setTimeout(poll, 200);
  }));
  function startImageDraft(isRefinement, message) {
    refining = isRefinement;
    $('prompt').value = '';
    $('prompt').dispatchEvent(new Event('input'));
    $('prompt').focus();
    status(message);
  }
  action('refine', () => startImageDraft(true, 'Введите уточнение для повторной генерации.'));
  action('newImage', () => {
    selectedArea = undefined;
    viewingHistory = false;
    startImageDraft(false, 'Опишите новое изображение для текущего слайда.');
  });
  action('cancel', async () => {
    task = await api('/tasks/' + task.id + '/cancel', 'POST', {});
    if (AIRequestHistory.find(task.id)) AIRequestHistory.remember(task);
    clearTimeout(timer);
    if (scenario === 'image') selectedArea = undefined;
    restorePreviousImage();
    taskStatus('Задача отменена.');
  });
  async function applyResult(source, where, sourceProfile, fromHistory = false, formatSlideKey) {
    const entry = AIRequestHistory.find(source.id), checkpoint = entry?.checkpoint;
    const isCurrent = source.id === task?.id;
    const image = source.result.kind === 'image';
    const placement = checkpoint?.placement || checkpoint?.inheritedPlacement;
    const repeat = image && (fromHistory || source.state === 'applied');
    let request;
    if (!image) {
      if (fromHistory) {
        const scope = where.scope;
        where = { ...await presentationCommand({action:'capture',scope}), scope };
        if (scope === 'selection' && !where.selectedText?.trim()) throw Error('Выделите текст на слайде и повторите применение из истории.');
      }
      request = { ...where, action: 'format', formatSlideKey, changes: profileChanges(source, where.scope, sourceProfile) };
    }
    else {
      if (repeat && placement) where = { ...where, slideKey: placement.slideKey, box: placement.box };
      const ratio = where.box ? where.box.w / where.box.h : where.customRatio;
      let data = source.result.data, width, height;
      if (ratio) {
        ({ data, width, height } = await AIImageLayout.normalize(data, ratio));
      } else {
        const preview = new Image();
        preview.src = data;
        await preview.decode();
        width = preview.naturalWidth; height = preview.naturalHeight;
      }
      request = { ...where, action: 'image', data, width, height, repeat: repeat ? placement : undefined };
      if (repeat) delete request.imageId;
    }
    if (isCurrent) lockedResult = true;
    let applied;
    try {
      applied = await presentationCommand(request, true);
    }
    catch (error) {
      if (isCurrent) {
        lockedResult = !error.noMutation;
        missingTarget = error.code === 'slide-missing';
      }
      if (checkpoint && !error.noMutation) checkpoint.unsafe = true;
      throw error;
    }
    if (formatSlideKey !== undefined) {
      if (isCurrent) lockedResult = false;
      const message = 'Оформление применено к этому слайду.';
      status(message);
      notify(message);
      return;
    }
    if (image && checkpoint) {
      const saved = checkpoint.placement;
      if (applied.duplicated && saved) {
        checkpoint.placement = { ...saved, copies: saved.copies + 1 };
      } else {
        const box = applied.box || placement?.box;
        if (box) checkpoint.placement = { slideKey: where.slideKey, box, primaryId: applied.imageId, copies: 0 };
      }
      checkpoint.target = { ...where, imageId: checkpoint.placement?.primaryId || applied.imageId };
      if (isCurrent) target = checkpoint.target;
    }
    const firstApply = source.state === 'ready';
    source.state = 'applied';
    if (isCurrent) {
      missingTarget = false;
      showResult();
    }
    const message = applied.duplicated ? 'Копия изображения вставлена.' :
      request.imageId ? 'Изображение заменено.' : image ? 'Изображение вставлено.' : 'Оформление применено.';
    status(message);
    notify(image&&isCurrent&&placingArea
      ? (request.imageId?'Изображение обновлено на слайде.':'Изображение вставлено на слайд.')
      : message);
    if (firstApply && session && source.sessionId === session.sessionId) {
      await api('/tasks/' + source.id + '/applied', 'POST', {}).catch(() => {});
    }
  }
  const insert = () => applyResult(task, target, baseline);
  action('insert', () => applyResult(task, target, baseline, viewingHistory));
  function frameRatio() {
    if ($('ratio').value === 'custom') return undefined;
    const [width,height] = $('ratio').value.split(':').map(Number);
    return width / height;
  }
  async function chooseArea(current) {
    status('Протяните рамку на слайде. Esc — отменить.');
    const box = await AIPresentationArea.choose(current.slideKey, frameRatio());
    if (!box) status('Выбор области отменён.');
    return box;
  }
  action('chooseFirst', async () => {
    if (selectedArea) {
      selectedArea = undefined;
      status('Выбранная область сброшена.');
      return;
    }
    const current = await presentationCommand({ action:'target' });
    const box = await chooseArea(current);
    if (box) {
      selectedArea = { ...current, box };
      status('Область выбрана. Введите описание и запустите генерацию.');
    }
  });
  action('chooseReady', async () => {
    const current = await presentationCommand({ action:'target' });
    const box = await chooseArea(current);
    if (!box) return;
    target = { ...current, scope:'document', box };
    selectedArea = undefined;
    missingTarget = false;
    await insert();
  });
  action('retarget', async () => {
    target = { ...await presentationCommand({ action:'target' }), scope:'document' };
    const checkpoint = AIRequestHistory.find(task.id)?.checkpoint;
    if (checkpoint) {
      checkpoint.target = target;
      checkpoint.placement = checkpoint.inheritedPlacement = undefined;
    }
    missingTarget = false;
    await insert();
  });
  async function openPreview(entry, fromHistory) {
    if (!entry) return;
    const source = entry.task, checkpoint = entry.checkpoint;
    const image = source.result?.kind === 'image';
    const format = source.result?.kind === 'formatted';
    const ready = ['ready','applied'].includes(source.state);
    const reapply = fromHistory || source.state === 'applied';
    const where = fromHistory ? checkpoint.target : target;
    const scope = where.scope;
    const changes = format ? profileChanges(source,scope,checkpoint.baseline) : undefined;
    const allow = ready && (image || Object.values(changes??{}).some(style=>Object.keys(style).length)) && !checkpoint.unsafe;
    let slides = format ? where.previewSlides : undefined;
    if(format&&(!slides||(scope==='document'&&slides.some(slide=>slide.slideKey==null)))){
      try{slides=(await presentationCommand({action:'capture',scope})).previewSlides;}
      catch(error){status(error.message,true);return;}
    }
    const applyPreview = formatSlideKey => runAction(() => {
      if (active()) throw Error('Дождитесь завершения текущей задачи.');
      return applyResult(source, where, checkpoint.baseline, reapply, formatSlideKey);
    });
    window.showPresentationResult({
      src: image ? source.result.data : undefined,
      slides,changes,
      text: format || image ? undefined :
        source.error || AIRequestHistory.label(entry),
      prompt: entry.request?.imageHistory?.length > 1
        ? entry.request.imageHistory.map((item,index)=>index?'Уточнение '+index+': '+item:'Исходное описание: '+item).join('\n')
        : entry.request?.prompt,
      apply: allow ? () => applyPreview() : undefined,
      applyToSlide: allow && format && scope === 'document' ? applyPreview : undefined,
      disabled: active() || busy || (!reapply && $('insert').disabled),
      label: image ? (source.state === 'applied' ? 'Вставить ещё раз' : reapply ? 'Вставить изображение' : $('insert').textContent) :
        scope === 'selection' ? 'Применить к выделению' : 'Применить ко всей презентации',
      chooseFrame: !fromHistory && !$('chooseReady').hidden && !$('chooseReady').disabled ? () => $('chooseReady').click() : undefined
    });
  }
  $('previewOpen').onclick = () => openPreview(AIRequestHistory.find(task?.id), viewingHistory);
  $('formatPreviewOpen').onclick = $('previewOpen').onclick;
  document.addEventListener('keydown', event => {
    const undoKey = event.code === 'KeyZ' || event.key.toLowerCase() === 'z';
    if (event.defaultPrevented || !event.ctrlKey || event.altKey || event.shiftKey || !undoKey ||
        event.target.closest?.('textarea,input,[contenteditable="true"]') || busy) return;
    const editor = parent.Asc?.editor || parent.editor;
    if (typeof editor?.Undo !== 'function') return;
    event.preventDefault();
    editor.Undo();
  });
  $('requestHistory').onchange = event => {
    const list = event.currentTarget;
    const entry = AIRequestHistory.find(list.value);
    list.value = '';
    if (!entry || busy) return;
    if (active()) {
      openPreview(entry, true);
      return;
    }
    select(entry.task.scenario);
    const { request, checkpoint } = entry;
    task = entry.task;
    AIRequestHistory.showTime(task.id);
    ({ target, baseline } = checkpoint);
    viewingHistory = true;
    lockedResult = !!checkpoint.unsafe;
    missingTarget = false;
    selectedArea = undefined;
    refining = false;
    if (scenario === 'image') {
      imageHistory = request.imageHistory || [];
      for (const key of ['ratio', 'ratioWidth', 'ratioHeight']) $(key).value = request[key];
    } else $('scope').value = request.scope;
    $('prompt').value = request.prompt;
    $('prompt').dispatchEvent(new Event('input'));
    if (task.result) showResult();
    status(task.state === 'failed' ? failure(task.error)
      : task.state === 'cancelled' ? 'Запрос отменён.' : 'Запрос открыт из истории.', task.state === 'failed');
    render();
    document.querySelector('main').scrollTop = 0;
    openPreview(entry, true);
  };
  for (const button of document.querySelectorAll('[data-scenario]')) button.onclick = () => select(button.dataset.scenario);
  $('prompt').addEventListener('input', render);
  $('prompt').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !$('send').disabled) {
      event.preventDefault();
      $('send').click();
    }
  });
  $('scope').addEventListener('change', render);
  $('ratio').addEventListener('change', () => {
    selectedArea = undefined;
    render();
  });
  Asc.plugin.init = async () => {
    try {
      const info = await presentationCommand({ action: 'inspect' });
      if (info.selectedText) $('scope').value = 'selection';
      window.__PRESENTATION_PANEL_READY__ = true;
    } catch (error) { status(error.message, true); }
    render();
  };
  Asc.plugin.button = () => {
    if (!window.AIAssistantPanelLifetime?.hide()) Asc.plugin.executeCommand('close', '');
  };
  window.addEventListener('pagehide', () => {
    clearTimeout(timer); clearInterval(heartbeat);
    if (session) fetch(base + '/session', { method: 'DELETE', keepalive: true,
      headers: { Authorization: 'Bearer ' + session.pluginToken } }).catch(() => {});
  });
})();
