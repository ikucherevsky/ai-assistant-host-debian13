(() => {
  let cancelSelection;
  let outline, outlineTimer, outlinedArea, outlineWorking, activity;
  const cursors=new Map();
  function rememberCursor(event) {
    const host=window.parent, logic=host.Asc?.editor?.WordControl?.m_oLogicDocument;
    const slide=logic?.Slides?.[logic.CurPage], key=slide?.Get_Id?.()||slide?.Id;
    if(!key||event.button!==0)return;
    try{
      const {clip,left,top,sx,sy}=slideMetrics(host,key), x=event.clientX, y=event.clientY;
      if(x>=clip.left&&x<=clip.right&&y>=clip.top&&y<=clip.bottom)cursors.set(key,{x:(x-left)/sx,y:(y-top)/sy});
    }catch{/* No editable slide at this point. */}
  }

  function slideMetrics(host, slideKey) {
    const control = (host.Asc?.editor || host.editor)?.WordControl;
    const logic = control?.m_oLogicDocument;
    const current = logic?.Slides?.[logic.CurPage];
    const key = current?.Get_Id?.() || current?.Id;
    if (!key || key !== slideKey) throw Error('Откройте нужный слайд перед выбором области.');
    const info = control.GetDrawingPageInfo?.(logic.CurPage);
    const canvas = control.m_oEditor?.HtmlElement?.getBoundingClientRect();
    const slide = info?.drawingPage;
    if (!canvas || !slide || !(info.width_mm > 0 && info.height_mm > 0)) {
      throw Error('Р7 не предоставил размеры слайда.');
    }
    const left = canvas.left + slide.left, top = canvas.top + slide.top;
    const sx = (slide.right - slide.left) / info.width_mm;
    const sy = (slide.bottom - slide.top) / info.height_mm;
    if (!(sx > 0 && sy > 0)) throw Error('Область слайда сейчас недоступна.');
    const clip = {
      left: Math.max(left, canvas.left, 0), top: Math.max(top, canvas.top, 0),
      right: Math.min(canvas.left + slide.right, canvas.right, host.innerWidth),
      bottom: Math.min(canvas.top + slide.bottom, canvas.bottom, host.innerHeight)
    };
    if (!(clip.right > clip.left && clip.bottom > clip.top)) throw Error('Область слайда сейчас недоступна.');
    return { left, top, sx, sy, width: info.width_mm, height: info.height_mm, clip };
  }

  function choose(slideKey, ratio) {
    cancelSelection?.();
    return new Promise((resolve, reject) => {
      const host = window.parent;
      const doc = host.document;
      let metrics = slideMetrics(host, slideKey), anchor, pointerId;
      const overlay = doc.createElement('div'), frame = doc.createElement('div');
      overlay.tabIndex = -1;
      overlay.dataset.presentationImageArea = 'true';
      Object.assign(overlay.style, {
        position: 'fixed', zIndex: '2147483000', overflow: 'hidden',
        cursor: 'crosshair', touchAction: 'none'
      });
      Object.assign(frame.style, {
        position: 'absolute', pointerEvents: 'none', boxSizing: 'border-box',
        border: '2px solid #7370e9', background: 'rgba(115,112,233,.16)', display: 'none'
      });
      function fitOverlay() {
        const {left, top, right, bottom} = metrics.clip;
        Object.assign(overlay.style, { left: left + 'px', top: top + 'px', width: (right-left) + 'px', height: (bottom-top) + 'px' });
      }
      function finish(box, error) {
        overlay.remove();
        host.removeEventListener('keydown', escape, true);
        host.removeEventListener('resize', cancelSelection);
        cancelSelection = undefined;
        if (error) reject(error);
        else resolve(box);
      }
      function escape(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(null);
      }
      function point(event) {
        const clamp = (value, max) => Math.max(0, Math.min(max, value));
        return { x: clamp((event.clientX - metrics.left) / metrics.sx, metrics.width),
          y: clamp((event.clientY - metrics.top) / metrics.sy, metrics.height) };
      }
      function update(event) {
        const p = point(event);
        const box = ratio ? ImageAreaGeometry.constrain(anchor, p, metrics, ratio) : {
          x: Math.min(anchor.x, p.x), y: Math.min(anchor.y, p.y), w: Math.abs(anchor.x - p.x), h: Math.abs(anchor.y - p.y)
        };
        const {left, top, sx, sy, clip} = metrics;
        Object.assign(frame.style, { display: 'block', left: (left - clip.left + box.x * sx) + 'px',
          top: (top - clip.top + box.y * sy) + 'px', width: (box.w * sx) + 'px', height: (box.h * sy) + 'px' });
        return box;
      }
      overlay.onpointerdown = event => {
        if (event.button !== 0 || pointerId !== undefined) return;
        try {
          metrics = slideMetrics(host, slideKey);
          fitOverlay();
          anchor = point(event);
          pointerId = event.pointerId;
          overlay.setPointerCapture(pointerId);
          update(event);
        } catch (error) { finish(null, error); }
      };
      overlay.onpointermove = event => { if (event.pointerId === pointerId) update(event); };
      overlay.onpointercancel = () => finish(null);
      overlay.onpointerup = event => {
        if (event.pointerId !== pointerId) return;
        try {
          const current = slideMetrics(host, slideKey);
          if (['left','top','sx','sy'].some(key => Math.abs(metrics[key] - current[key]) > .01)) {
            throw Error('Вид слайда изменился. Выберите область ещё раз.');
          }
          const {x, y, w, h} = update(event);
          if (w < 2 || h < 2) throw Error('Нарисуйте рамку размером не менее 2 × 2 мм.');
          finish({x, y, w, h});
        } catch (error) { finish(null, error); }
      };
      cancelSelection = () => finish(null);
      fitOverlay();
      overlay.append(frame);
      doc.body.append(overlay);
      host.addEventListener('keydown', escape, true);
      host.addEventListener('resize', cancelSelection);
      overlay.focus({preventScroll:true});
    });
  }

  function show(area, working, stage) {
    if (area === outlinedArea && working === outlineWorking) {
      if (activity) AIImageAreaActivity.update(activity, stage);
      return;
    }
    outline?.getAnimations({subtree:true}).forEach(animation => animation.cancel());
    outline?.remove();
    outline = activity = undefined;
    clearInterval(outlineTimer);
    outlinedArea = area;
    outlineWorking = working;
    if (!area) return;
    const host = window.parent;
    outline = host.document.createElement('div');
    outline.dataset.presentationImageOutline = 'true';
    Object.assign(outline.style, { position:'fixed', zIndex:'2147482999', pointerEvents:'none',
      boxSizing:'border-box' });
    host.document.body.append(outline);
    activity = AIImageAreaActivity.mount(outline, working);
    AIImageAreaActivity.update(activity, stage);
    function update() {
      try {
        const m = slideMetrics(host, area.slideKey);
        const {x,y,w,h} = area.box;
        const left = Math.max(m.left+x*m.sx,m.clip.left), top = Math.max(m.top+y*m.sy,m.clip.top);
        const right = Math.min(m.left+(x+w)*m.sx,m.clip.right), bottom = Math.min(m.top+(y+h)*m.sy,m.clip.bottom);
        outline.hidden = right <= left || bottom <= top;
        Object.assign(outline.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
      } catch {
        outline.hidden = true;
      }
    }
    update();
    outlineTimer = setInterval(update, 200);
  }

  window.parent.addEventListener('pointerdown',rememberCursor,true);
  window.AIPresentationArea = { choose, show, cursor:key=>cursors.get(key), cancel: () => cancelSelection?.() };
  window.addEventListener('pagehide', () => {
    window.parent.removeEventListener('pointerdown',rememberCursor,true);
    cancelSelection?.();
    show(undefined, false);
  }, {once:true});
})();
