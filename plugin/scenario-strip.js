(() => {
  const strip = document.querySelector('.scenario-strip');
  const list = strip.querySelector('nav');
  const previous = strip.querySelector('[data-scroll="-1"]');
  const next = strip.querySelector('[data-scroll="1"]');

  function updateArrows() {
    previous.disabled = list.scrollLeft <= 1;
    next.disabled = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1;
  }

  for (const arrow of [previous, next]) {
    arrow.addEventListener('click', () => {
      const direction = Number(arrow.dataset.scroll);
      list.scrollLeft += direction * Math.max(44, list.clientWidth * 0.7);
    });
  }
  list.addEventListener('scroll', updateArrows, { passive: true });
  list.addEventListener('focusin', event => {
    if (event.target.matches('[data-tab]')) {
      event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  new ResizeObserver(updateArrows).observe(list);
  updateArrows();
})();
