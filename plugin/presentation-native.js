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
      const idOf = item => item?.Slide?.Get_Id?.() || item?.Slide?.Id;
      function content() {
        return slides.flatMap((item, slideIndex) => {
          const bodies = item.GetAllShapes().map(shape => {
            const type = shape.Drawing?.getPlaceholderType?.();
            const group = type != null && [AscFormat.phType_title, AscFormat.phType_ctrTitle].includes(type) ? 'titles' : 'body';
            return { body: shape.GetDocContent?.(), group, id: shape.Drawing?.Get_Id?.(), drawing:shape.Drawing };
          });
          for(const object of item.GetAllDrawings?.() || []){
            const table=object.Drawing?.graphicObject;
            if(typeof table?.GetRowsCount!=='function'||typeof Api.private_CreateApiDocContent!=='function')continue;
            for(const row of table.Content || [])for(const cell of row.Content || []){
              if(cell.Content)bodies.push({body:Api.private_CreateApiDocContent(cell.Content),group:'body',id:object.Drawing?.Get_Id?.(),drawing:object.Drawing});
            }
          }
          return bodies.flatMap(({ body, group, id, drawing }) => (body?.GetAllParagraphs?.() || [])
            .map(paragraph => ({ paragraph, group, id, drawing, slideIndex })));
        }).filter(({ paragraph }) => paragraph.GetText().trim());
      }
      const selectedText = q.scope === 'selection' || q.scope === 'auto' || q.action === 'inspect' ? logic.GetSelectedText(false) || '' : '';
      if (q.action === 'inspect') return { ok: true, selectedText };
      const paragraphs = q.action === 'image' || q.action === 'target' ? [] : content();
      const text = paragraphs.map(({ paragraph }) => paragraph.GetText()).join('\n');
      const groupsKey = JSON.stringify(paragraphs.map(({ group, id }) => [group, id]));
      const deckKey = slides.map(item => item.Slide?.Get_Id?.() || item.Slide?.Id || '').join('|');
      const selectionKey = selectedText ? JSON.stringify([logic.CurPage, logic.GetSelectionBounds()]) : '';
      const slideKey = idOf(slide);
      if (q.action === 'target') {
        const caret=logic.FocusOnNotes?null:logic.GetTargetPosition?.();
        const point=caret||logic.GetCursorRealPosition?.();
        const cursor = point && Number.isFinite(point.X) && Number.isFinite(point.Y) && (caret||point.X||point.Y)
          ? { x: point.X, y: point.Y } : null;
        return { ok: true, index, deckKey, slideKey, cursor, textCursor:!!caret&&!!cursor };
      }
      if (q.action === 'capture') {
        const snapshot={ok:true,text,selectedText,selectionKey,deckKey,groupsKey,index};
        if(q.scope==='selection')return {...snapshot,
          previewSlides:[{number:index+1,width:slide.Slide.Width,height:slide.Slide.Height,selection:selectedText}]};
        const previewSlides=slides.map((item,i)=>({number:i+1,slideKey:idOf(item),width:item.Slide.Width,height:item.Slide.Height,boxes:[]}));
        const boxes=new Map();
        for(const {paragraph,group,id,drawing,slideIndex} of paragraphs){
          const key=id===undefined?paragraph:slideIndex+':'+id;
          let box=boxes.get(key);
          if(!box){
            const transform=drawing?.spPr?.xfrm;
            box={group,x:drawing?.x??transform?.offX,y:drawing?.y??transform?.offY,
              w:drawing?.extX??transform?.extX,h:drawing?.extY??transform?.extY,paragraphs:[]};
            boxes.set(key,box);
            previewSlides[slideIndex].boxes.push(box);
          }
          let textPr,fill;
          try {
            textPr=paragraph.Paragraph?.GetCalculatedTextPr?.();
            fill=textPr?.Unifill?.getRGBAColor?.();
          } catch { /* The text box can still be shown with the default preview font. */ }
          const rgb=fill&&[fill.R,fill.G,fill.B].every(Number.isFinite)?[fill.R,fill.G,fill.B]:null;
          box.paragraphs.push({text:paragraph.GetText(),font:textPr?.RFonts?.Ascii?.Name,size:textPr?.FontSize,
            bold:textPr?.Bold,italic:textPr?.Italic,color:rgb?'#'+rgb.map(n=>Math.round(n).toString(16).padStart(2,'0')).join(''):undefined});
        }
        return { ...snapshot, previewSlides };
      }
      if (q.action === 'image') {
        const destination=slides.find(item=>idOf(item)===q.slideKey);
        if (!destination) {
          throw Object.assign(Error('Исходный слайд удалён. Выберите слайд для готового изображения.'),{ code:'slide-missing' });
        }
        const nativeSlide=destination.Slide;
        const lock=nativeSlide.deleteLock?.Lock?.Type;
        if(!logic.CanEdit()||AscCommon.CollaborativeEditing.Get_GlobalLock()||
          (lock!=null&&lock!==AscCommon.locktype_None&&lock!==AscCommon.locktype_Mine)){
          throw Error('Редактирование исходного слайда заблокировано.');
        }
        function findImage(drawings, imageId) {
          for (const drawing of drawings) {
            if (drawing.isImage?.() && drawing.Get_Id() === imageId) return drawing;
            const nested = drawing.spTree && findImage(drawing.spTree, imageId);
            if (nested) return nested;
          }
        }
        if (q.imageId && !q.repeat) {
          const drawing = findImage(nativeSlide.getDrawingObjects(), q.imageId);
          if (!drawing) throw Error('Исходное изображение больше не найдено на слайде. Для отдельной вставки выберите «Новое изображение».');
          const imageLock=drawing.Lock?.Type;
          if ((imageLock!=null&&imageLock!==AscCommon.locktype_None&&imageLock!==AscCommon.locktype_Mine)||
            (slideKey===q.slideKey&&logic.Document_Is_SelectionLocked(AscCommon.changestype_Drawing_Props, undefined, undefined, [drawing]))) {
            throw Error('Редактирование изображения заблокировано.');
          }
          if (typeof drawing.replacePictureData !== 'function') throw Error('Эта версия Р7 не поддерживает замену изображения.');
          AscCommon.History.Create_NewPoint(AscDFH.historydescription_Presentation_SetImageProps);
          mutated = true;
          drawing.replacePictureData(q.data, q.width, q.height, false, 'stretch');
          drawing.Refresh_RecalcData({ Type: AscDFH.historyitem_ImageShapeSetBlipFill });
          return { ok: true, imageId: q.imageId };
        }
        const width = nativeSlide.Width * 36000;
        const height = nativeSlide.Height * 36000;
        if (!(width > 0 && height > 0)) throw Error('Не удалось определить размер слайда.');
        const box = q.box;
        if (box && (![box.x,box.y,box.w,box.h].every(Number.isFinite) || box.x < 0 || box.y < 0 ||
          box.w <= 0 || box.h <= 0 || (box.x+box.w)*36000 > width+.1 || (box.y+box.h)*36000 > height+.1)) {
          throw Error('Рамка выходит за границы слайда. Выберите область ещё раз.');
        }
        const clamp=(value,maximum)=>Math.max(0,Math.min(maximum,value));
        const atCursor=!box&&q.cursor&&[q.cursor.x,q.cursor.y].every(Number.isFinite);
        const cursorX=atCursor?clamp(q.cursor.x*36000, width-36000):0;
        const cursorY=atCursor?clamp(q.cursor.y*36000,height-36000):0;
        const factor = Math.min(width*.55/q.width,height*.55/q.height,(width-cursorX)/q.width,(height-cursorY)/q.height);
        const w = Math.max(1,Math.round(box ? box.w * 36000 : q.width * factor));
        const h = Math.max(1,Math.round(box ? box.h * 36000 : q.height * factor));
        if (slideKey===q.slideKey&&logic.Document_Is_SelectionLocked(AscCommon.changestype_Drawing_Props)) throw Error('Редактирование на слайде заблокировано.');
        AscCommon.History.Create_NewPoint(AscDFH.historydescription_Presentation_AddFlowImage);
        const image = Api.CreateImage(q.data, w, h);
        const imageId = image.Drawing.Get_Id();
        const x = box ? box.x * 36000 : atCursor ? cursorX : (width - w) / 2;
        const y = box ? box.y * 36000 : atCursor ? cursorY : (height - h) / 2;
        const primary = q.repeat?.primaryId && findImage(nativeSlide.getDrawingObjects(), q.repeat.primaryId);
        const duplicated = !!primary;
        const currentPosition = primary && !primary.group ? primary.spPr?.xfrm : undefined;
        const offset = duplicated ? 4 * Math.max(1, q.repeat.copies + 1) * 36000 : 0;
        const baseX = Number.isFinite(currentPosition?.offX) ? currentPosition.offX * 36000 : x;
        const baseY = Number.isFinite(currentPosition?.offY) ? currentPosition.offY * 36000 : y;
        const actualX = Math.round(Math.max(0, Math.min(width - w, baseX + offset)));
        const actualY = Math.round(Math.max(0, Math.min(height - h, baseY + offset)));
        image.SetPosition(actualX, actualY);
        mutated = true;
        if (destination.AddObject(image) === false) throw Error('Р7 отклонил вставку изображения.');
        return { ok: true, imageId, duplicated, box: { x: actualX/36000, y: actualY/36000, w: w/36000, h: h/36000 } };
      }

      if (q.deckKey !== deckKey) throw Error('Состав слайдов изменился. Запустите новую задачу.');
      if (text !== q.text) throw Error('Текст презентации изменился. Запустите новую задачу.');
      if (q.groupsKey !== undefined && q.groupsKey !== groupsKey) throw Error('Текстовые объекты изменились. Запустите новую задачу.');
      if (q.scope === 'selection' && (!selectedText || selectedText !== q.selectedText || selectionKey !== q.selectionKey)) {
        throw Error('Выделение изменилось. Запустите новую задачу.');
      }
      if ((q.scope === 'selection' || q.formatSlideKey === undefined) && logic.Document_Is_SelectionLocked(AscCommon.changestype_Drawing_Props)) {
        throw Error('Редактирование на слайде заблокировано.');
      }
      if (q.scope === 'selection') {
        const style = q.changes.all || {};
        if (!style.font && !style.size && !style.color) throw Error('В ответе отсутствуют поддерживаемые параметры оформления.');
        const fields = {};
        if (style.font) fields.RFonts = new AscCommonWord.CRFonts();
        if (style.font) fields.RFonts.SetAll(style.font, -1);
        if (style.size) fields.FontSize = style.size;
        if (style.color) {
          const [r,g,b] = [1,3,5].map(at => parseInt(style.color.slice(at, at + 2), 16));
          fields.Unifill = AscFormat.CreateSolidFillRGB(r,g,b);
        }
        AscCommon.History.Create_NewPoint(AscDFH.historydescription_Presentation_ParagraphAdd);
        mutated = true;
        logic.AddToParagraph(new AscCommonWord.ParaTextPr(fields), false);
        (window.Asc?.editor || window.editor)?.checkChangesSize?.();
        return { ok: true };
      }
      const methods = {};
      for (const group of ['titles', 'body']) {
        const changes = { ...q.changes.all, ...q.changes[group] };
        const operations = [];
        if (changes.font) operations.push(['SetFontFamily', [changes.font]]);
        if (changes.size) operations.push(['SetFontSize', [Math.round(changes.size * 2)]]);
        if (changes.color) operations.push(['SetColor', [1,3,5].map(at => parseInt(changes.color.slice(at, at + 2), 16))]);
        if (changes.align) operations.push(['SetJc', [changes.align]]);
        methods[group] = operations;
      }
      const destinationIndex = q.formatSlideKey === undefined ? undefined : slides.findIndex(item => idOf(item) === q.formatSlideKey);
      if (destinationIndex === -1) throw Error('Слайд удалён. Запустите новую задачу.');
      const targets = paragraphs.filter(({ group, slideIndex }) =>
        methods[group].length && (destinationIndex === undefined || slideIndex === destinationIndex));
      if (!targets.length) throw Error(destinationIndex === undefined
        ? 'В презентации нет текстовых элементов для предложенного оформления.'
        : 'На этом слайде нет текстовых элементов для предложенного оформления.');
      if (destinationIndex !== undefined) {
        const nativeSlide = slides[destinationIndex].Slide;
        const isLocked = lock => lock != null && lock !== AscCommon.locktype_None && lock !== AscCommon.locktype_Mine;
        const drawings = [...new Set(targets.map(({drawing}) => drawing).filter(Boolean))];
        if (!logic.CanEdit() || AscCommon.CollaborativeEditing.Get_GlobalLock() || isLocked(nativeSlide.deleteLock?.Lock?.Type) ||
          drawings.some(drawing => isLocked(drawing.Lock?.Type)) ||
          (destinationIndex === index && logic.Document_Is_SelectionLocked(AscCommon.changestype_Drawing_Props, undefined, undefined, drawings))) {
          throw Error('Редактирование на этом слайде заблокировано.');
        }
      }
      if (targets.some(({ paragraph, group }) => methods[group].some(([method]) => typeof paragraph[method] !== 'function'))) {
        throw Error('Установленная версия Р7 не поддерживает запрошенное оформление.');
      }
      AscCommon.History.Create_NewPoint(AscDFH.historydescription_Presentation_ParagraphAdd);
      for (const { paragraph, group } of targets) {
        for (const [method, args] of methods[group]) {
          mutated = true;
          if (paragraph[method](...args) === false) throw Error('Р7 отклонил оформление.');
        }
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, mutated, error: error.message, code: error.code };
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
          if (!result?.ok) throw Object.assign(Error(result?.error || 'Р7 не вернул результат.'), { noMutation: result?.mutated === false, code: result?.code });
          if(payload.action==='target'&&!result.textCursor)result.cursor=window.AIPresentationArea?.cursor(result.slideKey)??result.cursor;
          resolve(result);
        } catch (error) { reject(error); }
      });
    });
    const result = queue.then(run);
    queue = result.catch(() => {});
    return result;
  };
})();
