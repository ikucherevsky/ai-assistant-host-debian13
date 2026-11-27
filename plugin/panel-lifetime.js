(() => {
  const guid = 'asc.{B23577B0-9BD5-45E7-A218-1D2F22057BF4}';
  const host = window.parent;
  if (host === window) return;
  let frame, doc, controller;
  try {
    frame = window.frameElement;
    doc = host.document;
    controller = host.DE?.getController('Common.Controllers.Plugins') || host.PE?.getController('Common.Controllers.Plugins');
  } catch { return; }
  const view = controller?.panelPlugins;
  const api = controller?.api;
  const originalRun = api?.asc_pluginRun;
  if (!frame || !view?.fireEvent || typeof originalRun !== 'function') return;

  function ownsFrame() {
    return frame.isConnected && view.iframePlugin === frame;
  }
  function visible() {
    return ownsFrame() && frame.getClientRects().length > 0;
  }
  function show() {
    if (!ownsFrame()) return false;
    if (!visible()) {
      view.fireEvent('plugin:open', [view, 'onboard', 'open']);
      view.openedPluginMode?.(guid);
    }
    return true;
  }
  function hide() {
    if (!ownsFrame()) return false;
    if (visible()) {
      window.AIPreview?.hide();
      if (window.AIImageUI?.selecting) window.AIImageUI.clear();
      view.fireEvent('plugin:open', [view, 'onboard', 'close']);
      view.closedPluginMode?.(guid);
    }
    return true;
  }
  function closeButton(event) {
    if (!event.target.closest?.('#id-plugin-close') || !hide()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function run(pluginGuid, ...args) {
    if (typeof pluginGuid === 'string' && pluginGuid.toLowerCase() === guid.toLowerCase() && show()) return;
    return originalRun.call(this, pluginGuid, ...args);
  }

  // R7 normally unloads the inside-mode frame on close. Keep its runtime for this editor tab.
  const lifetime = { show, hide, visible };
  host.AIAssistantPanelLifetime = lifetime;
  api.asc_pluginRun = run;
  doc.addEventListener('click', closeButton, true);
  window.addEventListener('pagehide', () => {
    doc.removeEventListener('click', closeButton, true);
    if (api.asc_pluginRun === run) api.asc_pluginRun = originalRun;
    if (host.AIAssistantPanelLifetime === lifetime) delete host.AIAssistantPanelLifetime;
  }, { once: true });
})();
