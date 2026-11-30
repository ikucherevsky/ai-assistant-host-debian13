(() => {
  window.AINativeHeader?.dispose();
  const own = document.querySelector('body > header');
  const source = document.querySelector('.panel-launch .panel-telemetry');
  const icon = own?.querySelector('img');
  const owner = '54A61B37';
  const marker = '#current-plugin-box[data-ai-assistant-header="' + owner + '"]';
  const diagnostics = window.__R7_HEADER_TEST__ = { integrated: false, errors: [] };
  let box, frame, holder, style, orb, telemetry, interval, watcher, connectionWatcher, close;

  function unmount() {
    watcher?.disconnect();
    connectionWatcher?.disconnect();
    close?.removeEventListener('click', unmount, true);
    orb?.remove();
    telemetry?.remove();
    style?.remove();
    if (box?.dataset.aiAssistantHeader === owner) delete box.dataset.aiAssistantHeader;
    document.body.classList.remove('native-header-integrated');
    document.body.classList.remove('native-telemetry-visible');
    diagnostics.integrated = false;
  }

  function mirrorTelemetry() {
    for (const original of source.children) {
      const copy = telemetry.querySelector('.' + original.className);
      for (const [index, output] of [...original.querySelectorAll('output')].entries()) {
        copy.querySelectorAll('output')[index].textContent = output.textContent;
      }
      if (original.childElementCount) continue;
      if (copy.textContent !== original.textContent) copy.textContent = original.textContent;
      copy.title = original.classList.contains('panel-connection-status') ? original.textContent : original.title;
      const label = original.getAttribute('aria-label');
      if (label) copy.setAttribute('aria-label', label);
    }
    updateTelemetryPlacement();
  }

  function updateTelemetryPlacement() {
    telemetry.hidden = false;
    const bounds = telemetry.getBoundingClientRect();
    const style = parent.getComputedStyle(telemetry);
    const fits = bounds.width > 0 && bounds.height > 0 && style.visibility === 'visible' &&
      [...telemetry.children].every(item => item.clientWidth > 0 && item.scrollWidth <= item.clientWidth + 1) &&
      (!close || bounds.right <= close.getBoundingClientRect().left + 1);
    telemetry.hidden = !fits;
    document.body.classList.toggle('native-telemetry-visible', fits);
  }

  function check() {
    try {
      const doc = parent.document;
      const activeFrame = window.frameElement;
      const activeHolder = doc.getElementById('current-plugin-frame');
      const activeBox = doc.getElementById('current-plugin-box');
      const header = doc.getElementById('current-plugin-header');
      const label = header?.querySelector('label');
      if (!activeFrame || !activeHolder?.contains(activeFrame) || !activeBox || !activeFrame.getClientRects().length ||
          label?.textContent.trim() !== own.querySelector('strong')?.textContent.trim()) {
        if (diagnostics.integrated) unmount();
        return;
      }
      if (diagnostics.integrated && telemetry?.parentNode === header && style?.isConnected) {
        updateTelemetryPlacement();
        return;
      }
      unmount();
      frame = activeFrame;
      holder = activeHolder;
      box = activeBox;
      for (const stale of header.querySelectorAll('.ai-assistant-host-orb,.ai-assistant-host-status,.ai-assistant-host-telemetry')) stale.remove();
      for (const stale of doc.head.querySelectorAll('style')) if (stale.textContent.startsWith(marker)) stale.remove();
      box.dataset.aiAssistantHeader = owner;
      style = doc.createElement('style');
      style.textContent = `${marker}>#current-plugin-header{height:30px!important;padding:0 6px!important;display:flex!important;align-items:center;gap:4px}
${marker}>#current-plugin-frame{padding-top:30px!important}
${marker}>#current-plugin-header>label{position:static!important;margin:0!important;flex:0 1 auto;min-width:45px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
${marker} #id-plugin-close{position:static!important;flex:0 0 24px;margin:0!important;height:24px}
${marker} #id-plugin-close>button{height:24px!important;min-height:24px!important;width:24px!important;padding:2px!important}
${marker} .ai-assistant-host-orb{width:22px;height:22px;flex:0 0 22px}
${marker} .ai-assistant-host-telemetry{display:flex;align-items:center;justify-content:flex-end;gap:5px;flex:1;min-width:0;overflow:hidden;white-space:nowrap;font:10px/1.2 'Segoe UI',Arial,sans-serif;font-variant-numeric:tabular-nums}
${marker} .ai-assistant-host-telemetry[hidden]{display:none!important}
${marker} .panel-connection-status{min-width:0;overflow:hidden;text-overflow:ellipsis}
${marker} .panel-traffic{display:flex;gap:4px;flex:none}
${marker} .panel-traffic-tasks{flex:none}`;
      doc.head.append(style);
      orb = doc.createElement('img');
      orb.className = 'ai-assistant-host-orb';
      orb.src = icon.src;
      orb.alt = '';
      header.prepend(orb);
      telemetry = doc.importNode(source, true);
      telemetry.className = 'ai-assistant-host-telemetry';
      telemetry.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      close = header.querySelector('#id-plugin-close');
      const closeContainer = [...header.children].find(child => close && child.contains(close));
      header.insertBefore(telemetry, closeContainer ?? null);
      mirrorTelemetry();
      close?.addEventListener('click', unmount, true);
      watcher = new parent.MutationObserver(() => { if (!holder.contains(frame)) unmount(); });
      watcher.observe(holder, { childList: true });
      connectionWatcher = new MutationObserver(mirrorTelemetry);
      connectionWatcher.observe(source, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['title','aria-label'] });
      document.body.classList.add('native-header-integrated');
      diagnostics.integrated = true;
      diagnostics.hostHeight = header.getBoundingClientRect().height;
    } catch (error) {
      unmount();
      diagnostics.errors = [error.name];
    }
  }

  if (own && icon && source) {
    check();
    interval = setInterval(check, 800);
  }
  window.AINativeHeader = { refresh: check, dispose() { clearInterval(interval); unmount(); } };
  window.addEventListener('beforeunload', () => window.AINativeHeader?.dispose());
})();
