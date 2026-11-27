(() => {
  function lines(text) {
    return text.replace(/\r\n/g, '\n').split('\n');
  }

  function rows(source, result) {
    const a = lines(source), b = lines(result), output = [];
    let fromA = 0, fromB = 0;
    function gap(toA, toB) {
      while (fromA < toA || fromB < toB) {
        output.push([fromA < toA ? a[fromA++] : null, fromB < toB ? b[fromB++] : null]);
      }
    }
    if (a.length * b.length <= 250000) {
      const grid = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
      for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
          grid[i][j] = a[i] === b[j] ? 1 + grid[i + 1][j + 1] : Math.max(grid[i + 1][j], grid[i][j + 1]);
        }
      }
      for (let i = 0, j = 0; i < a.length && j < b.length;) {
        if (a[i] === b[j]) {
          gap(i, j);
          output.push([a[i++], b[j++]]);
          fromA = i;
          fromB = j;
        } else if (grid[i + 1][j] >= grid[i][j + 1]) i++;
        else j++;
      }
    }
    gap(a.length, b.length);
    return output;
  }

  window.renderPreviewComparison = (doc, source, result) => {
    const grid = doc.createElement('div');
    grid.className = 'ai-compare-grid';
    for (const title of ['Исходный текст', 'Результат']) {
      const heading = doc.createElement('strong');
      heading.textContent = title;
      grid.append(heading);
    }
    const changes = rows(source, result);
    for (const [before, after] of changes.slice(0, 2000)) {
      for (const [side, text] of [['before', before], ['after', after]]) {
        const cell = doc.createElement('div');
        cell.textContent = text ?? '';
        cell.className = 'ai-compare-cell';
        if (before !== after && text !== null) cell.dataset.changed = side;
        grid.append(cell);
      }
    }
    if (changes.length > 2000) {
      const limit = doc.createElement('p');
      limit.className = 'ai-compare-limit';
      limit.textContent = 'Показаны первые 2000 строк сравнения.';
      grid.append(limit);
    }
    return grid;
  };
})();
