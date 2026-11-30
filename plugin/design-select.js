(() => {
  const fields = [];
  let opened;

  function enhance(select, name) {
    const field = document.createElement('span');
    field.className = 'design-select';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'design-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    const value = document.createElement('span');
    trigger.append(value);
    const list = document.createElement('span');
    list.className = 'design-select-list';
    list.id = select.id + '-options';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', name);
    list.hidden = true;
    trigger.setAttribute('aria-controls', list.id);
    trigger.setAttribute('aria-expanded', 'false');
    select.before(field);
    field.append(select, trigger, list);
    select.hidden = true;

    function sync() {
      value.textContent = select.selectedOptions[0]?.textContent || 'Выберите';
      trigger.setAttribute('aria-label', name + ': ' + value.textContent);
      trigger.disabled = select.disabled;
      if (opened?.list === list && (!trigger.getClientRects().length || select.disabled)) close(false);
    }

    function change(next) {
      if (select.value !== next) {
        select.value = next;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync();
    }

    function close(focus) {
      if (opened?.list !== list) return;
      list.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      opened = undefined;
      if (focus) trigger.focus();
    }

    function open(direction) {
      if (opened?.list === list) return close(true);
      opened?.close(false);
      const options = [...select.options].filter(option => !option.hidden && !option.disabled);
      if (!options.length) return;
      const buttons = options.map(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.textContent = option.textContent;
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', String(option.selected));
        button.onclick = () => { close(true); change(option.value); };
        return button;
      });
      list.replaceChildren(...buttons);
      const rect = field.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 6;
      const above = rect.top - 6;
      const dropUp = below < Math.min(240, options.length * 30 + 10) && above > below;
      Object.assign(list.style, {
        left: rect.left + 'px',
        width: rect.width + 'px',
        top: dropUp ? 'auto' : rect.bottom + 4 + 'px',
        bottom: dropUp ? window.innerHeight - rect.top + 4 + 'px' : 'auto',
        maxHeight: Math.min(240, Math.max(below, dropUp ? above : 0)) + 'px'
      });
      list.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      opened = { list, field, close };
      const selected = options.findIndex(option => option.selected);
      buttons[selected < 0 ? (direction < 0 ? buttons.length - 1 : 0) : selected].focus({ preventScroll: true });
      const current = list.children[selected];
      if (current) list.scrollTop = Math.max(0, current.offsetTop - list.clientHeight + current.offsetHeight);
    }

    trigger.onclick = () => open(1);
    trigger.onkeydown = event => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      open(event.key === 'ArrowDown' ? 1 : -1);
    };
    list.onkeydown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === 'Tab') {
        close(true);
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const items = [...list.children];
        const index = items.indexOf(document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
        items[next].focus();
      }
    };
    select.addEventListener('change', sync);
    new MutationObserver(sync).observe(select, { childList: true, attributes: true, attributeFilter: ['disabled'] });
    fields.push(sync);
    sync();
  }

  document.querySelectorAll('select[data-design-label]:not([hidden])').forEach(select => {
    enhance(select, select.dataset.designLabel);
  });
  document.addEventListener('pointerdown', event => {
    if (opened && !opened.field.contains(event.target)) opened.close(false);
  });
  document.addEventListener('scroll', event => {
    if (opened && event.target.contains?.(opened.field)) opened.close(true);
  }, true);
  window.addEventListener('resize', () => opened?.close(false));
  window.AIDesignSelect = { sync: () => fields.forEach(update => update()) };
})();
