/* Local R7 experimental geometry adapter. Every instance is bound to its owner iframe. */
(function(){'use strict';
const WRAP={inline:0,square:1,tight:2,through:3,topAndBottom:4,behind:5,inFront:6};
class ImageAreaEngine{
 constructor(options={}){this.options=options;this.host=parent;this.api=this.host.Asc?.editor||this.host.editor;this.dd=this.api?.WordControl?.m_oDrawingDocument;this.viewer=this.host.document.getElementById('id_viewer');this.owner=crypto.randomUUID();this.revision=0;this.wrap='inFront';this.onKey=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();try{this.cancel();}catch(error){this.options.onError?.(error);}}else if(this.preview&&this.tx&&this.layer?.style.cursor==='default'){e.preventDefault();e.stopImmediatePropagation();}else if(this.tx&&(e.ctrlKey||e.metaKey)&&['s','z','y'].includes(e.key.toLowerCase())){e.preventDefault();e.stopImmediatePropagation();if(e.key.toLowerCase()==='z')this.cancel();}};this.move=e=>this.pointerMove(e);this.up=e=>this.pointerUp(e);this.resync=()=>this.refresh();}
 check(){if(!this.dd||!this.viewer||!this.api.AddImageToPage)throw Error('Режим выделения недоступен в этой версии Р7.');if(!this.host.AscCommon.CollaborativeEditing.Is_SingleUser())throw Error('Режим выделения доступен только в локальном документе.');}
 history(){return this.host.AscCommon.History;}
 images(){return this.api.GetDocument().GetAllImages();}
 id(i){return i.Drawing.Get_Id?.()||i.Drawing.Id;}
 captureArea(){
  if(!this.outlineOnly||!this.box)throw Error('Сначала выделите область.');
  const document=this.api.WordControl.m_oLogicDocument, box={...this.box};
  const page=document.Pages?.[box.page], size=this.dd.m_arrPages[box.page], element=document.Content?.[page?.Pos];
  const start=element?.Get_StartPage_Absolute?.();
  if(!size||!Number.isInteger(start)||start>box.page)throw Error('Не удалось закрепить область за страницей.');
  const area={box,wrap:this.wrap,owner:this.owner,anchor:{document,element,offset:box.page-start,width:size.width_mm,height:size.height_mm}};
  this.showArea(area);
  return area;
 }
 resolveArea(area){
  const anchor=area?.anchor, document=this.api.WordControl.m_oLogicDocument;
  if(!anchor||area.owner!==this.owner||anchor.document!==document)return null;
  const index=document.Content.indexOf(anchor.element);
  if(index<0)return null;
  const page=anchor.element.Get_StartPage_Absolute()+anchor.offset;
  const layout=document.Pages?.[page], size=this.dd.m_arrPages[page];
  if(!layout||!size||index<layout.Pos||index>layout.EndPos||
      Math.abs(size.width_mm-anchor.width)>.01||Math.abs(size.height_mm-anchor.height)>.01)return null;
  return {...area.box,page};
 }
 canPlaceArea(area){return !!this.resolveArea(area);}
 metrics(page){
  const p=this.dd.m_arrPages[page], b=p?.drawingPage;
  if(page<this.dd.m_lDrawingFirst||page>this.dd.m_lDrawingEnd||b?.pageIndex!==page||!this.viewer.clientWidth||!this.viewer.clientHeight)return null;
  const r=this.viewer.getBoundingClientRect(), sx=r.width/this.viewer.clientWidth, sy=r.height/this.viewer.clientHeight;
  return {width:p.width_mm,height:p.height_mm,left:r.left+b.left*sx,top:r.top+b.top*sy,
   sx:(b.right-b.left)/p.width_mm*sx,sy:(b.bottom-b.top)/p.height_mm*sy};
 }
 point(e){for(let n=Math.max(0,this.dd.m_lDrawingFirst);n<=this.dd.m_lDrawingEnd;n++){const m=this.metrics(n);if(m&&e.clientX>=m.left&&e.clientX<=m.left+m.width*m.sx&&e.clientY>=m.top&&e.clientY<=m.top+m.height*m.sy)return {page:n,x:(e.clientX-m.left)/m.sx,y:(e.clientY-m.top)/m.sy};}return null;}
 extent(e){if(!this.anchor)return null;const m=this.dragMetrics||this.metrics(this.anchor.page);return ImageAreaGeometry.constrain(this.anchor,{x:(e.clientX-m.left)/m.sx,y:(e.clientY-m.top)/m.sy},m,this.ratio);}
 report(message){this.options.onStatus?.(message);}
 error(e){try{this.cancel(false);}catch(_){}this.options.onError?.(e);this.report(e.message);}
 async preload(src){await R7Native.preloadImage(src);}
 startTransaction(){const h=this.history();this.tx={index:h.Index,points:h.Points.slice(),saved:h.SavedIndex,userSaved:h.UserSavedIndex,force:h.ForceSave,ids:new Set(this.images().map(i=>this.id(i))),auto:this.api.autoSaveGap,save:this.api.asc_Save};this.api.autoSaveGap=0;this.api.asc_Save=()=>this.report('Подтвердите размещение или отмените выделение перед сохранением.');}
 rollback(){if(!this.preview)return;const h=this.history();if(h.Index!==this.preview.index||h.Points[h.Index]!==this.preview.point)throw Error('Документ изменён вне предпросмотра. Проверьте временное изображение вручную.');while(h.Index>this.tx.index){const n=h.Index;this.api.Undo();if(h.Index>=n)throw Error('Р7 заблокировал отмену временного изображения.');}if(this.images().length!==this.tx.ids.size)throw Error('Не подтверждено удаление временного изображения.');h.Points=this.tx.points.slice();h.SavedIndex=this.tx.saved;h.UserSavedIndex=this.tx.userSaved;h.ForceSave=this.tx.force;this.preview=null;}
 finishTransaction(commit=false){try{if(!commit)this.rollback();}finally{if(this.tx){this.api.autoSaveGap=this.tx.auto;this.api.asc_Save=this.tx.save;}this.tx=null;this.preview=null;}}
 overlay(interactive=false){this.removeOverlay();const doc=this.host.document,other=doc.querySelector('[data-image-area-owner]');if(other)throw Error('Закройте другой режим выделения изображения.');this.layer=doc.createElement('div');this.layer.tabIndex=-1;this.layer.dataset.imageAreaOwner=this.owner;this.layer.dataset.imageAreaOverlay='true';Object.assign(this.layer.style,{position:'fixed',overflow:'hidden',zIndex:'2147483000',pointerEvents:interactive?'auto':'none',cursor:interactive?'crosshair':'default',touchAction:'none'});this.frame=doc.createElement('div');this.frame.dataset.imageAreaFrame='true';Object.assign(this.frame.style,{position:'absolute',pointerEvents:'none',boxSizing:'border-box',visibility:'hidden',width:'0px',height:'0px'});this.layer.append(this.frame);doc.body.append(this.layer);this.layer.onpointerdown=e=>this.pointerDown(e);this.layer.onpointercancel=()=>{if(this.dragging)this.pointerUp();};this.host.addEventListener('pointermove',this.move,true);this.host.addEventListener('pointerup',this.up,true);if(interactive)this.host.addEventListener('keydown',this.onKey,true);this.host.addEventListener('resize',this.resync);this.timer=setInterval(()=>this.refresh(),120);this.refresh();}
 removeOverlay(){clearTimeout(this.pending);this.pending=null;clearInterval(this.timer);this.timer=null;if(this.raf)this.host.cancelAnimationFrame(this.raf);this.raf=null;this.layer?.getAnimations?.({subtree:true}).forEach(a=>a.cancel());this.layer?.remove();this.layer=this.frame=null;this.generationActivity=null;this.host.removeEventListener('pointermove',this.move,true);this.host.removeEventListener('pointerup',this.up,true);this.host.removeEventListener('keydown',this.onKey,true);this.host.removeEventListener('resize',this.resync);this.anchor=null;this.dragging=false;}
 border(){this.frame.style.background='rgba(45,119,218,0.10)';const doc=this.host.document,ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');Object.assign(svg.style,{width:'100%',height:'100%',overflow:'visible'});for(const dashed of [false,true]){const edge=doc.createElementNS(ns,'rect');for(const [k,v] of Object.entries({x:1,y:1,fill:'none',stroke:dashed?'#1673de':'white','stroke-width':this.options.solidBorder?(dashed?1.25:2.5):2}))edge.setAttribute(k,v);if(dashed&&!this.options.solidBorder){edge.setAttribute('stroke-dasharray','8 8');if(this.options.animatedBorder&&!this.host.matchMedia('(prefers-reduced-motion: reduce)').matches){const a=doc.createElementNS(ns,'animate');for(const [k,v] of Object.entries({attributeName:'stroke-dashoffset',from:0,to:-16,dur:'0.8s',repeatCount:'indefinite'}))a.setAttribute(k,v);edge.append(a);}}svg.append(edge);}this.frame.replaceChildren(svg);}
 refresh(){if(!this.layer)return;if(this.dragging&&this.anchor)this.dragMetrics=this.metrics(this.anchor.page)||this.dragMetrics;const r=this.viewer.getBoundingClientRect();Object.assign(this.layer.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});const box=this.boundArea?this.resolveArea(this.boundArea):this.displayBox||this.box;if(!box){this.frame.style.visibility='hidden';return;}const m=this.metrics(box.page);if(!m){this.frame.style.visibility='hidden';return;}Object.assign(this.frame.style,{visibility:'visible',left:(m.left-r.left+box.x*m.sx)+'px',top:(m.top-r.top+box.y*m.sy)+'px',width:box.w*m.sx+'px',height:box.h*m.sy+'px'});if(this.progressLabel)this.progressLabel.style.display=box.w*m.sx>125&&box.h*m.sy>45?'block':'none';this.frame.querySelectorAll('svg>rect').forEach(e=>{e.setAttribute('width',Math.max(0,box.w*m.sx-2));e.setAttribute('height',Math.max(0,box.h*m.sy-2));});}
 async arm({data,width,height,ratio,wrap='inFront'}={}){
  this.cancel(false);this.check();
  this.outlineOnly=!data;
  this.ratio=ratio||width/height;
  this.imageRatio=width&&height?width/height:this.ratio;
  this.wrap=wrap;
  if(data){
   const rev=this.revision;
   await this.preload(data);
   if(rev!==this.revision)return;
   this.src=data;
   if(this.options.hideNativeSelection)this.clearNativeSelection();
   this.startTransaction();
  }
  try{this.overlay(true);this.layer.focus({preventScroll:true});this.border();this.report('Протяните область. За пределами страницы размер ограничивается, выделение сохраняется.');}
  catch(error){this.finishTransaction();throw error;}
 }
 pointerDown(e){if(e.button!==0||!this.tx&&!this.outlineOnly)return;try{const anchor=this.point(e);if(!anchor)return;clearTimeout(this.pending);this.pending=null;this.rollback();this.anchor=anchor;this.dragMetrics=this.metrics(anchor.page);this.box=this.displayBox=null;this.dragging=true;this.frame.style.width=this.frame.style.height='0px';this.frame.style.visibility='hidden';this.options.onChange?.(null);this.layer.setPointerCapture?.(e.pointerId);e.preventDefault();}catch(error){this.error(error);}}
 pointerMove(e){if(!this.dragging)return;this.box=this.extent(e);this.displayBox=this.wrap==='inline'&&this.preview?this.actual:null;if(!this.raf)this.raf=this.host.requestAnimationFrame(()=>{this.raf=null;this.refresh();});if(!this.outlineOnly){clearTimeout(this.pending);if(this.box?.w>=3&&this.box?.h>=3)this.pending=setTimeout(()=>this.updatePreview(),160);}}
 pointerUp(e){
  if(!this.dragging)return;
  try{
   if(e)this.box=this.extent(e);
   this.dragging=false;this.anchor=null;this.dragMetrics=null;clearTimeout(this.pending);this.pending=null;
   if(!this.box||this.box.w<3||this.box.h<3){this.rollback();this.box=this.displayBox=null;this.refresh();this.report('Минимальная сторона области — 3 мм. Выделите заново.');return;}
   if(!this.outlineOnly)this.updatePreview();
   if(this.outlineOnly||this.preview&&this.tx)this.options.onComplete?.();
  }catch(error){this.error(error);}
 }
 fit(box,ratio=this.imageRatio){const w=Math.min(box.w,box.h*ratio),h=w/ratio;return {page:box.page,x:box.x+(box.w-w)/2,y:box.y+(box.h-h)/2,w,h};}
 updatePreview(){clearTimeout(this.pending);this.pending=null;if(!this.box||!this.tx)return;try{const key=JSON.stringify([this.box,this.wrap]);if(this.preview?.key!==key){this.rollback();const pos=this.fit(this.box);this.api.AddImageToPage(this.src,pos.page,pos.x,pos.y,pos.w,pos.h,WRAP[this.wrap]);const image=this.images().find(i=>!this.tx.ids.has(this.id(i)));if(!image)throw Error('Временное изображение не создано.');const h=this.history();this.preview={key,index:h.Index,point:h.Points[h.Index],image,requested:pos};}const image=this.preview.image;this.actual={page:image.Drawing.PageNum,x:image.Drawing.X,y:image.Drawing.Y,w:image.GetWidth()/36000,h:image.GetHeight()/36000};this.displayBox=this.wrap==='inline'?this.actual:null;this.refresh();const info={box:{...this.box},actual:{...this.actual},wrap:this.wrap,ratio:this.ratio};if(this.options.hideNativeSelection)this.clearNativeSelection();this.options.onChange?.(info);this.report('Предпросмотр: '+this.actual.w.toFixed(1)+' × '+this.actual.h.toFixed(1)+(this.options.onComplete?' мм. Отпустите мышь; Esc — снять выделение.':' мм. Подтвердите или отмените.'));}catch(e){this.error(e);}}
 setWrap(wrap){if(!(wrap in WRAP))throw Error('Неизвестное обтекание');this.wrap=wrap;if(this.box)this.updatePreview();}
 applySelectedWrap(wrap) {
  const logic = this.api?.WordControl?.m_oLogicDocument;
  const selected = logic?.DrawingObjects?.selectedObjects;
  if (selected?.length !== 1 || !this.images().some(image => image.Drawing === selected[0].parent)) return false;
  const props = new this.host.Asc.asc_CImgProperty();
  props.asc_putWrappingStyle(WRAP[wrap]);
  this.api.ImgApply(props);
  return true;
 }
 clearNativeSelection(){const logic=this.api.WordControl.m_oLogicDocument;logic.DrawingObjects.resetSelection();if(logic.GetDocPosType()===this.host.docpostype_DrawingObjects)logic.SetDocPosType(this.host.docpostype_Content);logic.RemoveSelection?.();logic.UpdateSelection?.();}
 commit(){if(!this.preview||!this.tx)throw Error('Нет предпросмотра для вставки.');const h=this.history();if(h.Index!==this.preview.index||h.Points[h.Index]!==this.preview.point)throw Error('Документ изменился. Повторите выделение.');const result={box:{...this.box},actual:{...this.actual},wrap:this.wrap,before:this.tx.ids.size,after:this.images().length};this.finishTransaction(true);this.removeOverlay();this.box=this.displayBox=null;this.options.onChange?.(null);return result;}
 showArea(area,pending=false){
  this.outlineOnly=false;
  this.box=this.displayBox=null;
  this.boundArea=area;
  this.overlay(false);
  if(pending){
   this.generationActivity=AIImageAreaActivity.mount(this.frame,true);
   this.updateGeneration('Ожидание GigaCowork');
  }else this.border();
  this.refresh();
 }
 updateGeneration(stage){if(this.generationActivity)AIImageAreaActivity.update(this.generationActivity,stage);}
 async place(area,{data,width,height,guard}={}){
  this.check();
  if(area.owner!==this.owner)throw Error('Область относится к другой панели.');
  const rev=this.revision;
  this.updateGeneration('Подготовка изображения');
  const normalized=await AIImageLayout.normalize(data,area.box.w/area.box.h);
  await this.preload(normalized.data);
  if(rev!==this.revision||guard&&!guard())throw Error('Размещение отменено или задача больше не закреплена за областью.');
  const pos=this.resolveArea(area);
  if(!pos)throw Error('Исходную область вставки не удалось подтвердить.');
  const control=this.api.WordControl, document=control.m_oLogicDocument;
  const selection=document.GetSelectionState(), scroll={x:control.m_dScrollX,y:control.m_dScrollY};
  const before=new Set(this.images().map(i=>this.id(i)));
  this.updateGeneration('Размещение в документе');
  let image;
  try{
   this.api.AddImageToPage(normalized.data,pos.page,pos.x,pos.y,pos.w,pos.h,WRAP[area.wrap]);
   image=this.images().find(i=>!before.has(this.id(i)));
   if(!image)throw Error('Р7 не подтвердил вставку изображения.');
  }catch(error){error.uncertain=true;throw error;}
  finally{
   try{
    document.SetSelectionState(selection);
    document.UpdateSelection?.();
    if(control.m_dScrollX!==scroll.x)control.m_oScrollHorApi?.scrollToX(scroll.x);
    if(control.m_dScrollY!==scroll.y)control.m_oScrollVerApi?.scrollToY(scroll.y);
   }catch(error){console.warn('Не удалось восстановить позицию курсора после вставки изображения.',error);}
  }
  this.removeOverlay();
  this.boundArea=null;
  return {page:image.Drawing.PageNum,x:image.Drawing.X,y:image.Drawing.Y,w:image.GetWidth()/36000,h:image.GetHeight()/36000,
   cropped:normalized.changed,source:{width,height},crop:normalized.crop};
 }
 cancel(notify=true){this.revision++;try{this.finishTransaction();}finally{this.removeOverlay();this.outlineOnly=false;this.boundArea=null;this.box=this.displayBox=null;this.options.onChange?.(null);if(notify)this.options.onCancel?.();}}
}
window.ImageAreaEngine=ImageAreaEngine;
})();

