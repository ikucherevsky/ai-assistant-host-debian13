(() => {
  for (const field of document.querySelectorAll('main textarea, main input[type="text"]')) {
    const wrapper = document.createElement('span');
    wrapper.className = 'clearable-text';
    field.before(wrapper);
    wrapper.append(field);

    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'clear-text';
    clear.textContent = '×';
    clear.setAttribute('aria-label', 'Очистить поле');
    wrapper.append(clear);

    function update() {
      clear.hidden = field.value === '' || field.disabled || field.readOnly;
    }
    field.addEventListener('input', update);
    field.addEventListener('focus', update);
    new MutationObserver(update).observe(field, { attributeFilter: ['disabled', 'readonly'] });
    clear.addEventListener('click', () => {
      field.value = '';
      field.focus();
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    update();
  }
})();
