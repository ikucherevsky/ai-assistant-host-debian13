(function(){'use strict';
  // Per-panel document history. Never share credentials or route results between tabs.
  const records=[];
  const terminal=new Set(['ready','applied','failed','cancelled','unknown']);
  let preparing, active, shownId, ticker;
  const elapsedText=ms=>new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1}).format(ms/1000)+' с';
  function updateTime(){
    const timer=document.getElementById('requestTime');
    if(!timer)return;
    const completed=records.find(entry=>entry.task.id===shownId)?.elapsedMs;
    const running=preparing??active?.started;
    timer.hidden=running===undefined&&completed===undefined;
    timer.textContent=running!==undefined?elapsedText(performance.now()-running):
      completed===undefined?'':elapsedText(completed);
    if(running!==undefined&&ticker===undefined)ticker=setInterval(updateTime,100);
    if(running===undefined){clearInterval(ticker);ticker=undefined;}
  }
  function stop(id){
    if(active?.id!==id)return;
    active=undefined;
    updateTime();
  }
  window.AIRequestHistory={
    async measure(work){
      preparing=performance.now();
      shownId=undefined;
      updateTime();
      try{return await work();}finally{preparing=undefined;updateTime();}
    },
    track(task){
      if(preparing===undefined)return;
      active={id:task.id,started:preparing};
      preparing=undefined;
      shownId=task.id;
      updateTime();
    },
    showTime(id){shownId=id;updateTime();},
    stop,
    remember(task,snapshot,formatCapture,settings,checkpoint,request){
      let entry=records.find(e=>e.task.id===task.id);
      if(entry){entry.task=task;if(checkpoint)entry.checkpoint=checkpoint;}
      else{entry={task,snapshot,formatCapture,settings,checkpoint,request};records.unshift(entry);if(records.length>20)records.pop();}
      if(active?.id===task.id&&terminal.has(task.state)){
        entry.elapsedMs=Math.max(0,performance.now()-active.started);
        stop(task.id);
      }
      return entry;
    },
    find:id=>records.find(e=>e.task.id===id),latest:scenario=>records.find(e=>e.task.scenario===scenario),all:()=>records.slice(),
    label(entry){const t=entry.task,names={style:'Стиль текста',summary:'Вывод',presentation:'Слайды',questions:'Вопросы',image:'Изображение',format:'Форматирование'},styles={poetic:'Стихотворный',official:'Официально-деловой',conversational:'Разговорный',friendly:'Дружелюбный',humorous:'Шутливый',academic:'Академический',custom:'Свой стиль',technical:'Технический'};
      const prompt=entry.request?.prompt?.trim().replace(/\s+/g,' ');
      const description=prompt?' — '+(prompt.length>52?prompt.slice(0,52)+'…':prompt):'';
      const duration=entry.elapsedMs===undefined?'':' · '+elapsedText(entry.elapsedMs);
      return (t.scenario==='summary'&&entry.settings?.summaryFormat==='slides'?'Слайды · Текст':names[t.scenario])+(t.scenario==='style'?' · '+styles[t.style]:'')+' · '+new Date(t.created).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})+' · '+({queued:'В очереди',working:'В работе',ready:'Готово',applied:'Применено',cancelled:'Отменено',failed:'Ошибка',unknown:'Проверьте документ',applying:'Вставка'}[t.state]||t.state)+duration+description;
    }
  };
})();
