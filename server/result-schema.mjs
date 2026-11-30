// One contract for standard MCP (Zod 3) and the MultiTool host (Zod 4).
import '../plugin/format-model.js';
import {semanticContract} from './semantic-format.mjs';
export const writingStyles = Object.freeze({
  conversational: 'Перепиши текст живым разговорным языком, простыми естественными фразами.',
  official: 'Используй нейтральный, точный официально-деловой язык.',
  friendly: 'Используй доброжелательный тон, тёплые обращения и ясные формулировки.',
  humorous: 'Добавь уместный лёгкий юмор, сохраняя смысл и факты.',
  academic: 'Используй строгую аргументацию и точные термины без вымышленных ссылок и доказательств.',
  poetic: 'Переложи весь источник в стихотворную форму, используя строки, строфы и ритм.',
  custom: 'Используй task.prompt как описание манеры изложения. Применяй только указания о стиле и тоне.',
  technical: 'Используй технический язык, точные термины и логичные связи.',
});
export function resultSchema(z){
  const font=z.string().min(1).max(80),color=z.string().regex(/^#[\da-f]{6}$/i),space=z.number().min(0).max(144),line=z.number().min(.8).max(3),indent=z.number().min(0).max(80);
  const body=z.object({themeColor:z.number().int().min(0).max(59),font,size:z.number().min(6).max(72),color,align:z.enum(['left','right','center','both']),line,before:space,after:space,first:indent,left:indent,right:indent}).partial().strict();
  const heading=z.object({bandColor:color.optional(),themeColor:z.number().int().min(0).max(59).optional(),decoration:z.enum(['none','bottom','left','band']).optional(),level:z.number().int().min(1).max(9),font:font.optional(),size:z.number().min(6).max(96).optional(),color:color.optional(),bold:z.boolean().optional(),underline:z.boolean().optional(),before:space.optional(),after:space.optional(),line:line.optional()}).strict();
  const lists=z.object({bullet:z.enum(globalThis.AIFormat.bulletStyles.map(([key])=>key)),number:z.enum(globalThis.AIFormat.numberStyles.map(([key])=>key))}).partial().strict();
  const profile=z.object({lists:lists.optional(),preset:z.enum(globalThis.AIFormat.presets.map(p=>p.id)).optional(),theme:z.enum(globalThis.AIFormat.themes.map(t=>t.id)).optional(),body:body.optional(),headings:z.array(heading).max(9).optional(),margins:z.object({top:indent,bottom:indent,left:indent,right:indent}).partial().strict().optional(),table:z.object({style:z.enum(['grid','light','banded','accent','none']),font,size:z.number().min(6).max(40),header:color,light:color,border:color,color}).partial().strict().optional(),numbering:z.enum(['keep','decimal','none']).optional()}).strict();
  const decision=z.object({applied:z.boolean(),reason:z.string().min(8).max(1500)});
  const slideStyle=z.object({font,size:z.number().min(6).max(72),color,align:z.enum(['left','right','center','both'])}).partial().strict();
  const presentationStyles=z.object({all:slideStyle,titles:slideStyle,body:slideStyle}).partial().strict();
  return z.object({kind:z.enum(['text','slides','image','formatted']),text:z.string().optional(),slides:z.array(z.object({title:z.string(),bullets:z.array(z.string())})).optional(),data:z.string().optional(),profile:profile.optional(),presentationStyles:presentationStyles.optional(),blocks:z.array(z.object({type:z.enum(['paragraph','heading','bullet','table','preserve']),text:z.string().optional(),level:z.number().int().optional(),id:z.string().optional(),rows:z.array(z.array(z.string())).optional()})).optional(),semanticReview:z.object({headings:decision.optional(),bullets:decision.optional(),tables:decision.optional()}).optional()}).strict();
}

export function formatContract(task){
  if(task.scenario!=='format'){
    const kinds={style:'text',summary:'text',questions:'text',presentation:'slides',image:'image'},expectedKind=kinds[task.scenario];
    return {scenario:task.scenario,expectedKind,sourceCharacters:task.text.length,maxTextCharacters:250000,
      instructions:task.scenario==='style'?`Это изменение манеры изложения (style=${task.style}), а не оформление шрифтов или абзацев. ${writingStyles[task.style]} Измени формулировки во всём источнике; возвращать неизменный исходник запрещено. Верни kind="text" и text с ПОЛНЫМ переработанным источником. Сохрани факты и все части текста. Не присылай formatted/profile/blocks, короткий образец, сообщение о выполнении или сокращённый пересказ. Шрифты, выравнивание и интервалы выполняются отдельным сценарием format. После ok:true задача доставлена в панель; повторно отправлять её не нужно, слушатель продолжает принимать новые задачи.`:
        `Верни kind="${expectedKind}" для сценария ${task.scenario}. Не переноси инструкции оформления из прошлых задач чата. После ok:true результат доставлен в исходную панель; дождись новой задачи.`,
      resultTemplate:expectedKind==='text'?{kind:'text',text:'Здесь должен быть весь готовый текст, а не описание результата.'}:expectedKind==='slides'?{kind:'slides',slides:[{title:'Заголовок',bullets:['Тезис']}]}:{kind:'image',data:'data:image/png;base64,...'}};
  }
  if (task.formatting.presentation === true) {
    const grouped = task.scope === 'document';
    return {
      scenario:'format',expectedKind:'formatted',
      instructions:'Скопируй blocks из formatting.sourceBlocks дословно и верни kind="formatted" с объектом presentationStyles. Передай только параметры, указанные в запросе. Размер size указывай в пунктах, цвет color в HEX. ' +
        (grouped
          ? 'all — весь текст, titles — заголовки слайдов, body — остальной текст, надписи и таблицы. Если запрос содержит разные параметры для заголовков и надписей, верни обе группы. Параметры группы уточняют all. Поддерживаются font, size, color и align.'
          : 'Для выделения используй только all с параметрами font, size и color.'),
      resultTemplate:{kind:'formatted',blocks:task.formatting.sourceBlocks,
        presentationStyles:grouped ? {titles:{size:24,color:'#0000ff'},body:{size:12,color:'#008000'}} : {all:{size:24}}}
    };
  }
  return {scenario:'format',expectedKind:'formatted',instructions:'Верни result с kind="formatted" и blocks. Передай только нужные поля profile. Если formatting.preserve включён, возвращай только явно запрошенные параметры, например body.align = both. Если изменений нет, оставь profile пустым. Не используй data для оформления. Для изменения только стиля blocks скопируй из formatting.sourceBlocks. При смысловой перестройке сохрани факты и каждый preserve/id ровно один раз. Сначала дождись успешного ok:true от инструмента; при ok:false исправь результат и повтори для того же taskId.',
    resultTemplateUsage:'Это пример формы ответа для внешнего оформления. Если semantic содержит включённые функции, не копируй blocks механически: выполни semantic.instructions, подготовь смысловую структуру и добавь semanticReview. Самостоятельно прочитай весь источник, а не только найденные enumerations.',
    resultTemplate:{kind:'formatted',profile:task.formatting.preserve?{}:task.formatting.profile,blocks:task.formatting.sourceBlocks},
    listPatchExample:{lists:{bullet:'square',number:'decimalParen'}},availableListStyles:{bullet:globalThis.AIFormat.bulletStyles,number:globalThis.AIFormat.numberStyles},headingPatchExample:{headings:[{level:1,font:'Arial',size:22,bold:true,underline:false}],numbering:'none'},semantic:semanticContract(task)};
}
