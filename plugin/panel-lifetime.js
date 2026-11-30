(() => {
  const guid = 'asc.{B23577B0-9BD5-45E7-A218-1D2F22057BF4}';
  const host = window.parent;
  if (host === window) return;
  let frame, doc, controller, notification, notificationTimer, collapsed = false;
  try {
    frame = window.frameElement;
    doc = host.document;
    controller = [host.DE, host.PE].map(app=>app?.getController('Common.Controllers.Plugins'))
      .find(candidate=>candidate?.panelPlugins?.iframePlugin===frame);
  } catch { return; }
  const view = controller?.panelPlugins;
  const api = controller?.api;
  const originalRun = api?.asc_pluginRun;
  if (!frame || !view?.fireEvent || typeof originalRun !== 'function') return;

  function ownsFrame() {
    return frame.isConnected && view.iframePlugin === frame;
  }
  function visible() {
    if (collapsed || !ownsFrame() || host.getComputedStyle(frame).visibility !== 'visible') return false;
    const bounds = frame.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 && bounds.right > 0 && bounds.left < host.innerWidth;
  }
  function show() {
    if (!ownsFrame()) return false;
    if (!visible()) {
      collapsed = false;
      view.fireEvent('plugin:open', [view, 'onboard', 'open']);
      view.openedPluginMode?.(guid);
    }
    return true;
  }
  function hide() {
    if (!ownsFrame()) return false;
    if (visible()) {
      collapsed = true;
      window.AIPreview?.hide();
      window.AIPresentationPreview?.hide();
      window.AIPresentationArea?.cancel();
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
  function clearNotification() {
    host.clearTimeout(notificationTimer);
    notification?.remove();
    notification = undefined;
  }
  function notifyCollapsed(message) {
    if (visible() || !frame.isConnected) return;
    const button = ['left-btn-ai-assistant-host','left-btn-ai-assistant','left-btn-plugins']
      .map(id=>doc.getElementById(id)).find(element=>{
        const rect=element?.getBoundingClientRect();
        return rect?.width>0&&rect.height>0&&host.getComputedStyle(element).visibility==='visible';
      });
    clearNotification();
    const anchor = button?.getBoundingClientRect() ?? {top:44,right:36};
    const toast = doc.createElement('div');
    toast.dataset.aiAssistantToast = 'true';
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    const dark = document.documentElement.dataset.editorTheme?.endsWith('dark');
    Object.assign(toast.style, {
      position: 'fixed', zIndex: '2147483647', top: Math.max(4, Math.min(host.innerHeight-65,anchor.top-2)) + 'px',
      left: Math.min(anchor.right+8,Math.max(4,host.innerWidth-170)) + 'px', maxWidth: 'min(300px, calc(100vw - 60px))', pointerEvents: 'none',
      padding: '8px 12px', borderRadius: '8px', font: '13px/1.35 Segoe UI, Arial, sans-serif',
      color: dark ? '#f2f4f8' : '#242833', background: dark ? '#23262a' : '#fff',
      border: '1px solid ' + (dark ? '#697581' : '#d6dae4'), boxShadow: '0 5px 16px #24283332',
      transition: 'opacity 220ms ease-out'
    });
    doc.body.append(toast);
    notification = toast;
    notificationTimer = host.setTimeout(() => {
      toast.style.opacity = '0';
      notificationTimer = host.setTimeout(clearNotification, 230);
    }, 4000);
  }
  function run(pluginGuid, ...args) {
    if (typeof pluginGuid === 'string' && pluginGuid.toLowerCase() === guid.toLowerCase() && show()) return;
    return originalRun.call(this, pluginGuid, ...args);
  }

  // R7 normally unloads the inside-mode frame on close. Keep its runtime for this editor tab.
  const lifetime = { show, hide, visible, notifyCollapsed, working: false };
  host.AIAssistantPanelLifetime = lifetime;
  window.AIAssistantPanelLifetime = lifetime;
  api.asc_pluginRun = run;
  doc.addEventListener('click', closeButton, true);
  window.addEventListener('pagehide', () => {
    clearNotification();
    doc.removeEventListener('click', closeButton, true);
    if (api.asc_pluginRun === run) api.asc_pluginRun = originalRun;
    if (host.AIAssistantPanelLifetime === lifetime) delete host.AIAssistantPanelLifetime;
  }, { once: true });
})();
