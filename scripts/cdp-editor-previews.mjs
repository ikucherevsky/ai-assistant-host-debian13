import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

export async function checkEditorPreviews({ call, evaluate, until }) {
  const scripts = ['preview.js', 'presentation-preview.js', 'presentation-native.js'];
  const page = '<!doctype html><meta charset="utf-8"><div id="current-plugin-box"></div>' +
    '<iframe src="/panel"></iframe>';
  const panel = '<!doctype html><meta charset="utf-8">' +
    scripts.map(name => '<script defer src="/' + name + '"></script>').join('') +
    '<button id="previewOpen" type="button">Просмотр</button>';
  const files = new Map([['/', ['text/html', page]], ['/panel', ['text/html', panel]]]);
  for (const name of [...scripts, 'preview.css']) {
    const type = name.endsWith('.css') ? 'text/css' : 'text/javascript';
    files.set('/' + name, [type, await readFile(new URL('../plugin/' + name, import.meta.url))]);
  }
  const server = createServer((request, response) => {
    const file = files.get(request.url.split('?')[0]);
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': file[0] + '; charset=utf-8' }).end(file[1]);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = 'http://127.0.0.1:' + server.address().port;
    await call('Page.navigate', { url });
    await until(() => evaluate("Boolean(document.querySelector('iframe')?.contentWindow?.AIPreview)"));
    const inPanel = fn => evaluate('(' + fn.toString() + ")(document.querySelector('iframe').contentWindow, document)");
    await inPanel(async (panel, editor) => {
      panel.R7Native = {
        pageSettings: async () => ({
          sections: [{ widthMm: 210, heightMm: 297, marginsMm: { left: 20, right: 20, top: 20, bottom: 20 } }]
        })
      };
      panel.AIPreview.update({
        id: 'docx-slides',
        state: 'ready',
        result: {
          kind: 'slides',
          slides: ['Первый', 'Второй', 'Третий'].map(title => ({ title, bullets: ['Пункт'] }))
        }
      });
      await panel.AIPreview.open();
      editor.querySelector('dialog[open] .ai-preview-tile').click();
    });
    assert.equal(await inPanel(panel => panel.AIPreview.view().page), 0);
    for (const [key, position] of [['ArrowRight', 1], ['ArrowRight', 2], ['ArrowLeft', 1], ['ArrowLeft', 0]]) {
      const event = { key, code: key, windowsVirtualKeyCode: key === 'ArrowRight' ? 39 : 37 };
      await call('Input.dispatchKeyEvent', { ...event, type: 'keyDown' });
      await call('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
      assert.equal(await inPanel(panel => panel.AIPreview.view().page), position);
    }

    const result = await inPanel(async (panel, editor) => {
      panel.AIPreview.hide();
      const colors = [null, null];
      const slides = ['first', 'second'].map((id, index) => ({
        Slide: { Id: id, Width: 300, Height: 200 },
        GetAllShapes: () => [{
          Drawing: { Get_Id: () => id },
          GetDocContent: () => ({ GetAllParagraphs: () => [{
            GetText: () => 'Текст слайда ' + (index + 1),
            SetColor: (...channels) => { colors[index] = channels; }
          }] })
        }]
      }));
      const logic = { CanEdit: () => true, Document_Is_SelectionLocked: () => false };
      panel.Asc = { scope: {}, plugin: { callCommand: (execute, _, __, reply) => reply(execute()) } };
      panel.AscFormat = { phType_title: 0, phType_ctrTitle: 1 };
      panel.AscCommon = { History: { Create_NewPoint() {} }, CollaborativeEditing: { Get_GlobalLock: () => false } };
      panel.AscDFH = { historydescription_Presentation_ParagraphAdd: 1 };
      panel.Api = {
        WordControl: { m_oLogicDocument: logic },
        GetPresentation: () => ({
          GetSlidesCount: () => slides.length, GetSlideByIndex: i => slides[i], GetCurrentSlide: () => slides[0]
        })
      };
      const capture = await panel.presentationCommand({ action: 'capture', scope: 'document' });
      const changes = { all: { color: '#117733' } };
      let pending;
      const apply = formatSlideKey => {
        pending = panel.presentationCommand({ ...capture, action: 'format', scope: 'document', changes, formatSlideKey }, true);
      };
      const show = () => panel.showPresentationResult({
        slides: capture.previewSlides, changes, label: 'Применить ко всей презентации',
        apply: () => apply(), applyToSlide: apply
      });
      show();
      const dialog = editor.querySelector('dialog[open]');
      const button = dialog.querySelector('[data-action=insert]');
      const galleryLabel = button.textContent;
      dialog.querySelector('.ai-presentation-slide-card').click();
      dialog.querySelector('[aria-label="Следующий слайд"]').click();
      const detailLabel = button.textContent;
      button.click();
      await pending;
      const afterSingle = colors.slice();
      show();
      button.click();
      await pending;
      return { galleryLabel, detailLabel, afterSingle, afterAll: colors };
    });
    assert.deepEqual(result, {
      galleryLabel: 'Применить ко всей презентации',
      detailLabel: 'Применить к этому слайду',
      afterSingle: [null, [17, 119, 51]],
      afterAll: [[17, 119, 51], [17, 119, 51]]
    });
    console.log('CDP: DOCX переключает слайды с клавиатуры, PPTX применяет оформление к одному или ко всем слайдам.');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
