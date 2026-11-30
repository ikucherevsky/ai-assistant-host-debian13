import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {Store} from '../server/store.mjs';

const apiSource=readFileSync(new URL('../plugin/format-native.js',import.meta.url),'utf8');

test('«Текущее» применяет явно возвращённое выравнивание к выделенному абзацу',()=>{
  const store=new Store();
  const session=store.pair({panelId:randomUUID(),title:'Форматирование'});
  const text='Выделенный абзац';
  const blocks=[{type:'paragraph',text}];
  const task=store.task(session,{scenario:'format',scope:'selection',text,formatting:{
    profile:AIFormat.profile(),sourceBlocks:blocks,protectedIds:[],preserve:{style:true,colors:true}
  }});
  const claim=store.claim(session,task.id).claim;
  store.submit(session,task.id,claim,{kind:'formatted',blocks,profile:{body:{align:'left'}}});
  assert.deepEqual(task.formatting.profilePatch,{body:{align:'left'}});

  const calls=[];
  const props={ToJSON:()=>({}),SetIndLeft:()=>calls.push('left indent'),SetJc:value=>calls.push(value)};
  const range={GetText:()=>text,GetAllParagraphs:()=>[paragraph],SetUnderline(){}};
  const paragraph={Paragraph:{},GetClassType:()=> 'paragraph',GetParaPr:()=>props,GetStyle:()=>null,
    ToJSON:()=>({}),GetRange:()=>range,GetText:()=>text,GetNumbering:()=>null};
  const doc={GetElementsCount:()=>1,GetElement:()=>paragraph,GetRangeBySelect:()=>range,GetSections:()=>[],
    Document:{IsTextSelectionUse:()=>true},CreateNumbering:()=>({ GetLevel:()=>({SetCustomType(){}}),Num:{GetLvl:()=>({Format:0})} })};
  const params={action:'apply',scope:'selection',profile:task.result.profile,preserve:task.formatting.preserve,
    profilePatch:task.formatting.profilePatch,guard:JSON.stringify({scope:'selection',selection:text,indices:[0],paragraphs:[{}],sections:[]})};
  const context={window:{},Api:{GetDocument:()=>doc},Asc:{scope:{aiAssistant:params}}};
  runInNewContext(apiSource,context);
  const result=context.window.AIFormatCommand();
  assert.equal(result.ok,true,result.error);
  assert.deepEqual(calls,['left']);
});
