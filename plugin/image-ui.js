(function(){'use strict';
const $=id=>document.getElementById(id),assistant=window.AIAssistant;
let area=null,binding=null,selecting=null,sequence=0;
const presets=[['1:1',1,'1:1 · квадрат'],['3:4',3/4,'3:4 · портрет'],['4:3',4/3,'4:3 · альбом'],['16:9',16/9,'16:9 · широкий'],['9:16',9/16,'9:16 · вертикальный'],['3:2',1.5,'3:2 · фото'],['2:3',2/3,'2:3 · портретное фото'],['golden',(1+Math.sqrt(5))/2,'1,618:1 · золотое сечение'],['golden-portrait',2/(1+Math.sqrt(5)),'1:1,618 · золотое сечение'],['2:1',2,'2:1 · панорама']];
for(const [id,value,label] of presets){const o=document.createElement('option');o.value=id;o.textContent=label;$('imageRatio').append(o);}$('imageRatio').value='16:9';
const ratio=()=>presets.find(p=>p[0]===$('imageRatio').value)[1];
function status(message,error=false){assistant.status(message,error);}
const engine=new ImageAreaEngine({animatedBorder:false,solidBorder:true,hideNativeSelection:true,onComplete:()=>{if(selecting)action(accept)();},onStatus:status,onError:e=>{clearArea(false);status(e.message,true);},onChange:info=>{window.AIImagePreview=info;},onCancel:()=>{clearArea(false);status('Область сброшена.');}});
function generationStage(task){return ({queued:'Запрос в очереди GigaCowork',working:task?.progress?.at(-1)?.message||'Генерация изображения',applying:'Подготовка и размещение изображения',ready:'Изображение получено',applied:'Изображение размещено',failed:'Не удалось сгенерировать изображение',cancelled:'Генерация отменена',unknown:'Проверьте результат вставки в документе'})[task?.state]||'';}
function progress(){const t=assistant.state.task,show=assistant.state.tab==='image'&&t?.scenario==='image';$('imageGenerationProgress').hidden=!show;if(!show)return;const stage=generationStage(t),running=['queued','working','applying'].includes(t.state),done=['ready','applied'].includes(t.state),bar=$('imageGenerationBar');$('imageGenerationStage').textContent=stage;bar.classList.toggle('is-running',running);bar.classList.toggle('is-complete',done);bar.setAttribute('aria-valuetext',running?stage+'; точный процент не предоставляется генератором':stage);if(done){bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.setAttribute('aria-valuenow','100');}else bar.removeAttribute('aria-valuenow');if(binding)engine.updateGeneration(stage);}
function canPlace(task){return task?.scenario==='image'&&task.result?.kind==='image'&&['ready','applied'].includes(task.state);}
function sync(){progress();const t=assistant.state.task,pending=t&&t.scenario==='image'&&['queued','working','applying'].includes(t.state),ready=assistant.state.tab==='image'&&canPlace(t);$('imageControls').hidden=assistant.state.tab!=='image';const reset=!!(area||selecting);$('imageControls').classList.toggle('has-area',reset);$('imageChooseFirst').disabled=!reset&&!!pending;$('imageChooseFirst').lastElementChild.textContent=reset?'Сбросить выбранную область':'Сначала выбрать область';$('imageChooseReady').hidden=!ready;$('imageChooseReady').textContent=t?.state==='applied'?'Повторить вставку рамкой':'Вставить изображение рамкой';$('imageChooseReady').disabled=!!selecting;$('imageRatio').disabled=!!pending||reset;$('imageWrap').disabled=!!pending;document.querySelectorAll('[data-image-wrap]').forEach(b=>b.disabled=!!pending);$('imageAreaStatus').textContent=selecting?'Протяните рамку и отпустите мышь. Esc — снять выделение.':area?'Размер области '+area.box.w.toFixed(1)+' × '+area.box.h.toFixed(1)+' мм.':'Без рамки изображение будет вставлено в место курсора на момент запуска.';}
function clearArea(cancelEngine=true){sequence++;R7Native.releaseImageCursor(binding?.cursor);binding=null;area=null;selecting=null;try{if(cancelEngine)engine.cancel(false);}finally{sync();}}
async function choose(first){window.AIPreview?.hide();if(binding)throw Error('Дождитесь генерации или снимите область.');clearArea();const selection=++sequence;selecting=first?'first':'ready';sync();const task=assistant.state.task;let img;if(!first){if(!canPlace(task))throw Error('Сначала получите изображение.');const dims=await assistant.dimensions(task.result.data);if(sequence!==selection)return;img={data:task.result.data,...dims,ratio:dims.width/dims.height};}else img={ratio:ratio()};try{await engine.arm({...img,wrap:$('imageWrap').value});}catch(e){selecting=null;sync();throw e;}}
async function accept(){if(!selecting)return;if(selecting==='first'){area=engine.captureArea();selecting=null;status('Область выбрана. Введите описание и отправьте запрос. Esc — снять выделение.');sync();return;}const t=assistant.state.task;if(!canPlace(t))throw Error('Готовое изображение больше недоступно.');t.state='applying';try{const placed=engine.commit();window.AIImageLast=placed;selecting=null;await assistant.markImageApplied(t,'frame');status('Изображение вставлено рамкой.');}catch(e){t.state='unknown';throw e;}finally{assistant.render();sync();}}
function prepare(){if(selecting)throw Error('Завершите выделение мышью или нажмите Esc.');if(area&&!engine.canPlaceArea(area))throw Error('Документ изменился после выбора области. Выберите область заново.');const p=presets.find(p=>p[0]===$('imageRatio').value),spec=AIImageLayout.request(area?.box,ratio(),p[2]);return {spec,prompt:'\nПараметры изображения для выбранной области: '+JSON.stringify(spec)+'. Соотношение ширины к высоте '+spec.aspectRatio.toPrecision(10)+'. Создай настоящее изображение с указанными пропорциями; используй widthPx и heightPx, если инструмент поддерживает их. Если он ограничивает форматы, возьми ближайший: плагин обрежет края по центру под точную область. Главный объект размести в центре, оставь безопасное поле 10%, не добавляй рамки и поля. Физический размер в документе '+spec.widthMm+' × '+spec.heightMm+' мм.'};}
function capturePlacement(){return area?{area}:{cursor:R7Native.captureImageCursor(),width:Number($('width').value)};}
function queued(task,placement){
  if(!placement)return;
  binding={taskId:task.id,sessionId:assistant.state.session.sessionId,panelId:assistant.state.panelId,...placement,handling:false};
  if(placement.area)engine.showArea(placement.area,true);
  sync();
}
function notify(message){window.AIAssistantPanelLifetime?.notifyCollapsed?.(message);}
async function receive(task){
  const bound=binding;
  if(!bound||bound.taskId!==task.id)return;
  if(['cancelled','failed'].includes(task.state)){
    clearArea();

    return;
  }
  if(task.state!=='ready'||bound.handling)return;
  bound.handling=true;
  task.state='applying';
  const current=()=>binding===bound&&assistant.state.session?.sessionId===bound.sessionId&&
    assistant.state.panelId===bound.panelId&&task.state==='applying';
  assistant.render();
  try{
    const size=await assistant.dimensions(task.result.data);
    if(!current())throw Error('Размещение отменено или задача больше не закреплена за областью.');
    let result;
    if(bound.area)result=await engine.place(bound.area,{data:task.result.data,...size,guard:current});
    else{
      const width=Number.isFinite(bound.width)&&bound.width>=20&&bound.width<=160?bound.width:100;
      const scale=Math.min(width/size.width,200/size.height);
      await R7Native.insertImageAtCursor(bound.cursor,{data:task.result.data,width:size.width*scale,height:size.height*scale},current);
    }
    window.AIImageLast={...result,taskId:task.id,sessionId:bound.sessionId,automatic:true};
    notify('Изображение вставлено в документ.');
    binding=null;
    area=null;
    await assistant.markImageApplied(task,bound.area?'frame':'cursor');
    status('Изображение вставлено.');
  }catch(error){
    if(task.state==='applying')task.state=error.uncertain?'unknown':'ready';
    if(binding===bound){binding=null;area=null;engine.cancel(false);}
    status(error.message+(error.uncertain?' Проверьте документ перед повторной вставкой.':' Изображение готово. Нажмите «Вставить изображение рамкой», чтобы выбрать место.'),true);
    notify(error.uncertain?'Проверьте результат вставки в документе.':'Изображение готово. Выберите место для вставки.');
  }finally{R7Native.releaseImageCursor(bound.cursor);assistant.render();sync();}
  return true;
}
function action(fn){return async()=>{try{await fn();}catch(e){status(e.message,true);}finally{sync();}};}
$('imageChooseFirst').onclick=action(()=>{if(area||selecting){clearArea();status('Область сброшена.');return;}return choose(true);});$('imageChooseReady').onclick=action(()=>choose(false));window.addEventListener('keydown',event=>{if(event.key==='Escape'&&(area||selecting)){event.preventDefault();event.stopImmediatePropagation();action(()=>{clearArea();status('Область сброшена.');})();}},true);$('imageRatio').onchange=()=>{if(area)clearArea();sync();};function syncWrapIcons(){document.querySelectorAll('[data-image-wrap]').forEach(b=>{const active=b.dataset.imageWrap===$('imageWrap').value;b.setAttribute('aria-checked',String(active));b.tabIndex=active?0:-1;});}document.querySelectorAll('[data-image-wrap]').forEach(b=>{b.onclick=()=>{$('imageWrap').value=b.dataset.imageWrap;$('imageWrap').dispatchEvent(new Event('change'));};b.onkeydown=e=>{const buttons=[...document.querySelectorAll('[data-image-wrap]')],i=buttons.indexOf(b);let n;if(['ArrowDown','ArrowRight'].includes(e.key))n=(i+1)%buttons.length;else if(['ArrowUp','ArrowLeft'].includes(e.key))n=(i+buttons.length-1)%buttons.length;else return;e.preventDefault();buttons[n].click();buttons[n].focus();};});syncWrapIcons();$('imageWrap').onchange=()=>{syncWrapIcons();const wrap=$('imageWrap').value;if(selecting){engine.setWrap(wrap);sync();}else if(area&&!binding){area={...area,wrap};engine.showArea(area);sync();}else if(engine.applySelectedWrap(wrap))status('Обтекание изображения обновлено.');};
window.addEventListener('beforeunload',()=>clearArea());
function failureMessage(reason=''){
  if(/\b429\b|too many requests|rate.?limit/i.test(reason))return 'Генератор изображений временно ограничил число запросов (429). Повторите запуск позже. Описание сохранено.';
  return reason||'Не удалось сгенерировать изображение. Повторите запрос.';
}
function requestOptions(){return {ratio:$('imageRatio').value,wrap:$('imageWrap').value};}
function restoreOptions(options){
  if(!options)return;
  $('imageRatio').value=options.ratio;
  $('imageWrap').value=options.wrap;
  syncWrapIcons();
  sync();
}
window.AIImageUI={requestOptions,restoreOptions,failureMessage,prepare,capturePlacement,queued,receive,sync,clear:clearArea,engine,get selecting(){return selecting;},get area(){return area;},get binding(){return binding;}};
sync();
})();

