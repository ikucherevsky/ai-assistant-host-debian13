(function () {
  'use strict';
  // Logical payload size, not HTTP/MCP wire bytes. Never store document contents.
  const encoder = new TextEncoder(), outbound = new Set(), inbound = new Set(), failures = new Set();
  let sent = 0, received = 0;
  function size(value) { return encoder.encode(JSON.stringify(value)).byteLength; }
  function format(value) {
    const units = ['Б', 'КиБ', 'МиБ', 'ГиБ'];
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return value.toLocaleString('ru-RU', {maximumFractionDigits: unit ? 1 : 0}) + ' ' + units[unit];
  }
  function render() {
    document.getElementById('trafficSent').textContent = format(sent);
    document.getElementById('trafficReceived').textContent = format(received);
    const tasks = document.getElementById('trafficTasks');
    tasks.textContent = outbound.size + '/' + inbound.size + (failures.size ? '/' + failures.size : '');
    tasks.title = 'Отправлено: ' + outbound.size + ' · Готово: ' + inbound.size +
      (failures.size ? ' · Ошибок: ' + failures.size : '');
    tasks.setAttribute('aria-label', tasks.title);
  }
  window.AITraffic = {
    sent(task) {
      if (outbound.has(task.id)) return;
      // Export snapshots stay inside the Bridge; credentials and HTTP polling are excluded.
      const payload = {};
      for (const key of ['scenario', 'scope', 'text', 'prompt', 'style', 'formatting']) {
        if (task[key] !== undefined) payload[key] = task[key];
      }
      sent += size(payload);
      outbound.add(task.id);
      render();
    },
    received(task) {
      if (!outbound.has(task.id) || inbound.has(task.id) || !task.result || !['ready', 'applied'].includes(task.state)) return;
      received += size(task.result);
      inbound.add(task.id);
      render();
    },
    failed(task) {
      if (!outbound.has(task.id) || failures.has(task.id) || task.state !== 'failed') return;
      failures.add(task.id);
      render();
    }
  };
})();
