import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../plugin/image-area-engine.js', import.meta.url), 'utf8'), {window});
const Engine = window.ImageAreaEngine;

test('рамка следует за исходным элементом при редактировании и переносе на другую страницу', () => {
  let start = 0;
  const element = {Get_StartPage_Absolute: () => start};
  const document = {Content: [element], Pages: [{Pos: 0, EndPos: 0}]};
  const size = {width_mm: 210, height_mm: 297};
  const engine = Object.assign(Object.create(Engine.prototype), {
    owner: 'panel', outlineOnly: true, box: {page: 0, x: 25, y: 40, w: 60, h: 35},
    api: {WordControl: {m_oLogicDocument: document}}, dd: {m_arrPages: [size]}, showArea() {}
  });
  const area = engine.captureArea();
  document.Content.push({});
  document.Pages[0].EndPos = 1;
  assert.equal(engine.resolveArea(area).page, 0);

  document.Content.unshift({});
  document.Pages = [{Pos: 0, EndPos: 0}, {Pos: 1, EndPos: 2}];
  engine.dd.m_arrPages.push(size);
  start = 1;
  assert.deepEqual({...engine.resolveArea(area)}, {...engine.box, page: 1});

  // Replacing or deleting the original anchor must not insert onto an unrelated page.
  document.Content[1] = {};
  assert.equal(engine.resolveArea(area), null);
});

test('смещение рамки внутри многостраничного элемента сохраняется при перепагинации', () => {
  let start = 0;
  const element = {Get_StartPage_Absolute: () => start};
  const size = {width_mm: 210, height_mm: 297};
  const document = {Content: [element], Pages: [{Pos: 0, EndPos: 0}, {Pos: 0, EndPos: 0}]};
  const engine = Object.assign(Object.create(Engine.prototype), {
    owner: 'panel', outlineOnly: true, box: {page: 1, x: 30, y: 40, w: 60, h: 35},
    api: {WordControl: {m_oLogicDocument: document}}, dd: {m_arrPages: [size, size]}, showArea() {}
  });
  const area = engine.captureArea();
  start = 1;
  document.Content.unshift({});
  document.Pages = [{Pos: 0, EndPos: 0}, {Pos: 1, EndPos: 1}, {Pos: 1, EndPos: 1}];
  engine.dd.m_arrPages.push(size);
  assert.deepEqual({...engine.resolveArea(area)}, {...engine.box, page: 2});
  engine.dd.m_arrPages[2] = {width_mm: 297, height_mm: 210};
  assert.equal(engine.resolveArea(area), null);
});
