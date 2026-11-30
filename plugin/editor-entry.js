(() => {
  let slides = false;
  try {
    slides = /\/presentationeditor\//i.test(parent.location.pathname);
  } catch { /* A standalone preview uses the document panel. */ }
  const destination = new URL(slides ? 'presentation.html' : 'index.html', location.href);
  destination.search = location.search;
  destination.searchParams.set('v', 'r7-editor-entry');
  location.replace(destination.href);
})();
