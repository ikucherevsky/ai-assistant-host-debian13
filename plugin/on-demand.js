(() => {
  window.connectAIHost = async function (pair, showStatus) {
    try { return await pair(); }
    catch (error) {
      if (!error.hostUnavailable) throw error;
    }
    showStatus('Запускаем AI Assistant…');
    let response;
    try {
      response = await fetch('http://127.0.0.1:47848/start', {
        method: 'POST',
        headers: { 'X-R7-Launch': '1' },
        signal: AbortSignal.timeout(45000)
      });
    } catch {
      throw Error('Помощник запуска недоступен. Запустите GigaCowork или проверьте его установку, затем повторите действие в AI Assistant.');
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw Error(detail.error || 'Не удалось запустить GigaCowork. Повторите попытку.');
    }
    return pair();
  };
})();
