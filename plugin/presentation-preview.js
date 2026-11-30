(() => {
  let doc = document;
  try { if(parent.document.getElementById('current-plugin-box'))doc=parent.document; } catch {}
  const make = (tag, text, cls) => {
    const el = doc.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const css = make('link');
  css.rel = 'stylesheet';
  css.href = new URL('preview.css?v=presentation-navigation', location.href).href;
  doc.head.append(css);
  const dialog = make('dialog', null, 'ai-result-dialog ai-image-preview');
  dialog.setAttribute('aria-label','Быстрый просмотр');
  const header = make('div',null,'ai-preview-head'), heading = make('strong','Быстрый просмотр');
  const close = make('button','×'), insert = make('button','Вставить'), frame = make('button','Вставить изображение рамкой');
  heading.tabIndex = -1;
  heading.setAttribute('autofocus','');
  close.type = insert.type = frame.type = 'button';
  close.setAttribute('aria-label','Закрыть');
  insert.dataset.action = 'insert';
  frame.dataset.action = 'frame';
  const body = make('div',null,'ai-preview-body'), actions = make('div',null,'ai-preview-actions');
  const image = make('img');
  const request = make('p', null, 'ai-presentation-preview-request');
  const output = make('div', null, 'ai-presentation-preview-text');
  const navigation = make('div', null, 'ai-preview-crumbs');
  const back = make('button','Все слайды');
  const previous = make('button','‹'), next = make('button','›'), position = make('span');
  back.type=previous.type=next.type='button';
  navigation.hidden=true;
  navigation.setAttribute('role','group');
  navigation.setAttribute('aria-label','Навигация по слайдам');
  previous.setAttribute('aria-label','Предыдущий слайд');
  next.setAttribute('aria-label','Следующий слайд');
  position.setAttribute('aria-live','polite');
  navigation.append(back,previous,position,next);
  let updateApply;
  function renderSlides(slides,changes,index,focus=back) {
    output.replaceChildren();
    output.classList.toggle('ai-presentation-slide-grid',index===undefined&&slides.length>1);
    navigation.hidden=index===undefined||slides.length<2;
    position.textContent=navigation.hidden?'':`Слайд ${index+1} из ${slides.length}`;
    previous.disabled=navigation.hidden||index===0;
    next.disabled=navigation.hidden||index===slides.length-1;
    previous.onclick=()=>renderSlides(slides,changes,index-1,previous);
    next.onclick=()=>renderSlides(slides,changes,index+1,next);
    back.onclick=()=>{
      renderSlides(slides,changes);
      output.children[index]?.focus();
    };
    const pages=index===undefined?slides:[slides[index]];
    updateApply(index===undefined?undefined:pages[0]);
    for(const [offset,slide] of pages.entries()){
      const card=make(index===undefined&&slides.length>1?'button':'section',null,'ai-presentation-slide-card');
      const label=slide.selection?'Выделение · слайд '+slide.number:'Слайд '+slide.number;
      card.append(make('strong',label));
      const surface=make('div',null,'ai-presentation-slide-surface');
      const width=slide.width>0?slide.width:338.67,height=slide.height>0?slide.height:190.5;
      surface.style.aspectRatio=width+' / '+height;
      const boxes=slide.selection?[{group:'body',paragraphs:[{text:slide.selection}]}]:(slide.boxes??[]);
      for(const {group,x,y,w,h,paragraphs} of boxes){
        const box=make('div',null,'ai-presentation-slide-box');
        if([x,y,w,h].every(Number.isFinite)&&w>0&&h>0){
          box.classList.add('positioned');
          Object.assign(box.style,{left:(x/width*100)+'%',top:(y/height*100)+'%',width:(w/width*100)+'%',minHeight:(h/height*100)+'%'});
        }
        const style={...changes.all,...changes[group]};
        for(const paragraph of paragraphs){
          const line=make('p',paragraph.text);
          const size=style.size??paragraph.size??(group==='titles'?30:20);
          line.style.fontSize=(size*25.4/72/width*100)+'cqw';
          line.style.fontFamily=style.font??paragraph.font??'';
          line.style.fontWeight=(paragraph.bold??(group==='titles'))?'700':'400';
          if(paragraph.italic)line.style.fontStyle='italic';
          if(style.color||paragraph.color)line.style.color=style.color??paragraph.color;
          if(style.align)line.style.textAlign=style.align==='both'?'justify':style.align;
          box.append(line);
        }
        surface.append(box);
      }
      if(!boxes.length)surface.append(make('p','Текст отсутствует','ai-presentation-slide-empty'));
      card.append(surface);
      if(card.localName==='button'){card.type='button';card.onclick=()=>renderSlides(slides,changes,offset);}
      output.append(card);
    }
    body.scrollTop=0;
    if(!navigation.hidden)(focus.disabled?back:focus).focus({preventScroll:true});
  }
  dialog.addEventListener('keydown',event=>{
    if(navigation.hidden||event.altKey||event.ctrlKey||event.metaKey||!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    (event.key==='ArrowLeft'?previous:next).click();
  });
  image.alt = 'Сгенерированная иллюстрация';
  header.append(heading,close); body.append(image,output); actions.append(insert,frame);
  dialog.append(header,request,navigation,body,actions); doc.body.append(dialog);
  close.onclick = () => dialog.close();
  window.AIPresentationPreview = { hide() { if (dialog.open) dialog.close(); } };
  window.showPresentationResult = ({src, text, slides, changes, prompt, apply, applyToSlide, disabled, label, chooseFrame}) => {
    dialog.classList.toggle('ai-image-preview', !!src);
    dialog.classList.toggle('ai-presentation-compact', !src&&!slides);
    dialog.classList.toggle('ai-presentation-deck', !!slides);
    navigation.hidden=true;
    heading.textContent = src ? 'Быстрый просмотр' : slides ? 'Предпросмотр оформления' : 'Просмотр результата';
    dialog.setAttribute('aria-label',heading.textContent);
    image.hidden = !src;
    if (src) image.src = src;
    else image.removeAttribute('src');
    request.hidden = !prompt;
    request.textContent = prompt ? 'Запрос — ' + prompt : '';
    output.hidden = !text && !slides;
    output.textContent = text || '';
    output.classList.remove('ai-presentation-slide-grid');
    dialog.dataset.editorTheme = document.documentElement.dataset.editorTheme || 'light';
    insert.hidden = !apply;
    updateApply = slide => {
      const single = !!slide && !!applyToSlide;
      insert.textContent = single ? 'Применить к этому слайду' : label || '';
      insert.disabled = disabled || (single && slide.slideKey == null);
      insert.onclick = () => {
        dialog.close();
        if (single) applyToSlide(slide.slideKey);
        else apply?.();
      };
    };
    if (slides) renderSlides(slides,changes);
    else updateApply();
    frame.hidden = !chooseFrame;
    frame.onclick = () => { dialog.close(); chooseFrame?.(); };
    actions.hidden = !apply && !chooseFrame;
    if (!dialog.open) dialog.showModal();
  };
  window.addEventListener('pagehide', () => { dialog.remove(); css.remove(); }, {once:true});
})();
