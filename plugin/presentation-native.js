(() => {
  // R7 serializes this function into the editor's command context.
  function execute() {
    let mutated = false;
    try {
      const q = Asc.scope.presentationRequest;
      const presentation = Api.GetPresentation();
      const slides = Array.from({ length: presentation.GetSlidesCount() }, (_, index) => presentation.GetSlideByIndex(index));
      const slide = presentation.GetCurrentSlide();
      const index = slides.findIndex(item => item.Slide === slide.Slide);
      const logic = Api.WordControl.m_oLogicDocument;
      function content() {
        return slides.flatMap(item => item.GetAllShapes()).flatMap(shape => {
          const body = shape.GetDocContent?.();
          return body?.GetAllParagraphs?.() || [];
        }).filter(paragraph => paragraph.GetText().trim());
      }
      const paragraphs = q.action === 'image' || q.action === 'target' ? [] : content();
      const selectedText = q.scope === 'selection' || q.action === 'inspect' ? logic.GetSelectedText(false) || '' : '';
      const text = paragraphs.map(paragraph => paragraph.GetText()).join('\n');
      const deckKey = slides.map(item => item.Slide?.Get_Id?.() || item.Slide?.Id || '').join('|');
      const selectionKey = selectedText ? JSON.stringify([logic.CurPage, logic.GetSelectionBounds()]) : '';
      if (q.action === 'inspect') return { ok: true, selectedText };
      const slideKey = slide.Slide?.Get_Id?.() || slide.Slide?.Id;
      if (q.action === 'target') {
        const point = logic.GetCursorRealPosition?.();
        const cursor = point && Number.isFinite(point.X) && Number.isFinite(point.Y) && (point.X || point.Y)
          ? { x: point.X, y: point.Y } : null;
        return { ok: true, index, deckKey, slideKey, cursor };
      }
      if (q.action === 'capture') return { ok: true, text, selectedText, selectionKey, deckKey };
      if (q.deckKey !== deckKey) throw Error('Состав слайдов изменился. Запустите новую задачу.');

      if (q.action === 'image') {
        if (!q.slideKey || slideKey !== q.slideKey) throw Error('Откройте слайд, на котором запущена генерация.');
        const nativeSlide = slide.Slide;
        const width = nativeSlide.Width * 36000;
        const height = nativeSlide.Height * 36000;
        if (!(width > 0 && height > 0)) throw Error('Не удалось определить размер слайда.');
        const factor = Math.min(width * .55 / q.width, height * .55 / q.height);
        const w = Math.round(q.width * factor), h = Math.round(q.height * factor);
        const image = Api.CreateImage(q.data, w, h);
        const x = q.cursor ? Math.max(0, Math.min(q.cursor.x * 36000, width - w)) : (width - w) / 2;
        const y = q.cursor ? Math.max(0, Math.min(q.cursor.y * 36000, height - h)) : (height - h) / 2;
        image.SetPosition(Math.round(x), Math.round(y));
        mutated = true;
        if (slide.AddObject(image) === false) throw Error('Р7 отклонил вставку изображения.');
        return { ok: true };
      }

      if (text !== q.text) throw Error('Текст презентации изменился. Запустите новую задачу.');
      if (q.scope === 'selection' && (!selectedText || selectedText !== q.selectedText || selectionKey !== q.selectionKey)) {
        throw Error('Выделение изменилось. Запустите новую задачу.');
      }
      if (logic.Document_Is_SelectionLocked(AscCommon.changestype_Drawing_Props)) {
        throw Error('Редактирование на слайде заблокировано.');
      }
      if (q.scope === 'selection') {
        const style = q.changes;
        if (!style.font && !style.size && !style.color) throw Error('В ответе отсутствуют поддерживаемые параметры оформления.');
        const fields = {};
        if (style.font) fields.RFonts = new AscCommonWord.CRFonts();
        if (style.font) fields.RFonts.SetAll(style.font, -1);
        if (style.size) fields.FontSize = style.size;
        if (style.color) {
          const [r,g,b] = [1,3,5].map(at => parseInt(style.color.slice(at, at + 2), 16));
          fields.Color = { r,g,b };
        }
        AscCommon.History.Create_NewPoint(AscDFH.historydescription_Presentation_ParagraphAdd);
        mutated = true;
        logic.AddToParagraph(new AscCommonWord.ParaTextPr(fields), false);
        return { ok: true };
      }
      const targets = paragraphs;
      const changes = q.changes;
      const supported = [];
      if (changes.font) supported.push(['SetFontFamily', [changes.font]]);
      if (changes.size) supported.push(['SetFontSize', [Math.round(changes.size * 2)]]);
      if (changes.color) {
        supported.push(['SetColor', [1,3,5].map(at => parseInt(changes.color.slice(at, at + 2), 16))]);
      }
      if (changes.align && q.scope !== 'selection') supported.push(['SetJc', [changes.align === 'both' ? 'both' : changes.align]]);
      if (!supported.length || !targets.length) throw Error('В ответе отсутствуют поддерживаемые параметры оформления.');
      if (targets.some(target => supported.some(([method]) => typeof target?.[method] !== 'function'))) {
        throw Error('Установленная версия Р7 не поддерживает запрошенное оформление.');
      }
      for (const target of targets) {
        for (const [method, args] of supported) {
          mutated = true;
          if (target[method](...args) === false) throw Error('Р7 отклонил оформление.');
        }
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, mutated, error: error.message };
    }
  }

  let queue = Promise.resolve();
  window.presentationCommand = function (payload, write = false) {
    const run = () => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Р7 не подтвердил операцию.')), 15000);
      Asc.scope.presentationRequest = payload;
      Asc.plugin.callCommand(new Function('return JSON.stringify((' + execute.toString() + ')());'), false, write, value => {
        clearTimeout(timer);
        try {
          const result = JSON.parse(value);
          if (!result?.ok) throw Object.assign(Error(result?.error || 'Р7 не вернул результат.'), { noMutation: result?.mutated === false });
          resolve(result);
        } catch (error) { reject(error); }
      });
    });
    const result = queue.then(run);
    queue = result.catch(() => {});
    return result;
  };
})();
