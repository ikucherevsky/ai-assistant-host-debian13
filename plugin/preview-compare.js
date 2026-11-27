(() => {
  const segmenter = new Intl.Segmenter('ru', { granularity: 'sentence' });
  const wordPattern = /[\p{L}\p{M}\p{N}]+/gu;

  function sentences(text) {
    return text.split(/\r?\n/).flatMap(line =>
      [...segmenter.segment(line.trim())].map(item => item.segment.trim()).filter(Boolean));
  }

  function wordSet(text) {
    return new Set((text.toLocaleLowerCase('ru').match(wordPattern) || []).slice(0, 160));
  }

  function similarity(left, right) {
    let overlap = 0;
    for (const word of left) if (right.has(word)) overlap++;
    return 2 * overlap / Math.max(1, left.size + right.size);
  }

  function align(before, after) {
    const m = before.length, n = after.length;
    if ((m + 1) * (n + 1) > 250000) {
      return Array.from({ length: Math.max(m, n) }, (_, i) => [before[i] || '', after[i] || '']);
    }

    const groups = items => items.map((text, i) => ({
      single: wordSet(text),
      pair: items[i + 1] ? wordSet(text + ' ' + items[i + 1]) : null
    }));
    const left = groups(before), right = groups(after);
    const scores = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
    const steps = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
    // A small penalty for joining preserves one-to-one pairs when the evidence is similar.
    const choices = [[1, 1], [1, 2], [2, 1], [1, 0], [0, 1]];
    for (let i = m; i >= 0; i--) {
      for (let j = n; j >= 0; j--) {
        if (i === m && j === n) continue;
        let best = Infinity;
        for (const [index, [a, b]] of choices.entries()) {
          if (i + a > m || j + b > n) continue;
          let cost = 0.92;
          if (a && b) {
            const exact = a === 1 && b === 1 && before[i] === after[j];
            const score = similarity(left[i][a === 2 ? 'pair' : 'single'], right[j][b === 2 ? 'pair' : 'single']);
            cost = exact ? 0 : 1.45 - score + (a + b === 3 ? 0.72 : 0);
          }
          cost += scores[i + a][j + b];
          if (cost < best) {
            best = cost;
            steps[i][j] = index;
          }
        }
        scores[i][j] = best;
      }
    }
    const rows = [];
    for (let i = 0, j = 0; i < m || j < n;) {
      const [a, b] = choices[steps[i][j]];
      rows.push([before.slice(i, i + a).join(' '), after.slice(j, j + b).join(' ')]);
      i += a;
      j += b;
    }
    return rows;
  }

  function diff(before, after) {
    const tokens = text => text.match(/\s+|[\p{L}\p{M}\p{N}]+|[^\s]/gu) || [];
    const a = tokens(before), b = tokens(after);
    const sharedA = new Set(), sharedB = new Set();
    let start = 0, endA = a.length, endB = b.length;
    while (start < endA && start < endB && a[start] === b[start]) {
      sharedA.add(start);
      sharedB.add(start++);
    }
    while (start < endA && start < endB && a[endA - 1] === b[endB - 1]) {
      sharedA.add(--endA);
      sharedB.add(--endB);
    }
    // Skip whitespaces and punctuation when aligning changed phrases.
    const words = (parts, end) => parts.slice(start, end)
      .map((text, at) => ({ text, at: at + start }))
      .filter(part => /[\p{L}\p{M}\p{N}]/u.test(part.text));
    const x = words(a, endA), y = words(b, endB);
    if ((x.length + 1) * (y.length + 1) <= 120000) {
      const table = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
      for (let i = x.length - 1; i >= 0; i--) {
        for (let j = y.length - 1; j >= 0; j--) {
          table[i][j] = x[i].text === y[j].text
            ? 1 + table[i + 1][j + 1]
            : Math.max(table[i + 1][j], table[i][j + 1]);
        }
      }
      for (let i = 0, j = 0; i < x.length && j < y.length;) {
        if (x[i].text === y[j].text) {
          sharedA.add(x[i++].at);
          sharedB.add(y[j++].at);
        } else if (table[i + 1][j] >= table[i][j + 1]) i++;
        else j++;
      }
    }
    function chunks(parts, shared) {
      const output = [];
      for (const [i, text] of parts.entries()) {
        const changed = !shared.has(i) && (!/^\s+$/u.test(text) || !shared.has(i - 1) && !shared.has(i + 1));
        const previous = output.at(-1);
        if (previous?.changed === changed) previous.text += text;
        else output.push({ text, changed });
      }
      return output;
    }
    return [chunks(a, sharedA), chunks(b, sharedB)];
  }

  window.createPreviewComparison = (source, result) => align(sentences(source), sentences(result)).map(([before, after]) => ({
    before, after, changed: before !== after,
  }));

  window.renderPreviewComparison = (doc, comparison, onlyChanges) => {
    const grid = doc.createElement('div');
    grid.className = 'ai-compare-grid';
    for (const title of ['Исходный текст', 'Новый вариант']) {
      const heading = doc.createElement('strong');
      heading.textContent = title;
      grid.append(heading);
    }
    const visible = onlyChanges ? comparison.filter(row => row.changed) : comparison;
    for (const row of visible.slice(0, 2000)) {
      const { before, after, changed } = row;
      const parts = row.parts ??= changed ? diff(before, after) : [[{ text: before }], [{ text: after }]];
      for (const [index, fragments] of parts.entries()) {
        const cell = doc.createElement('div');
        cell.className = 'ai-compare-cell';
        for (const { text, changed } of fragments) {
          const fragment = changed ? doc.createElement('mark') : doc.createTextNode(text);
          if (changed) {
            fragment.textContent = text;
            fragment.dataset.side = index === 0 ? 'before' : 'after';
          }
          cell.append(fragment);
        }
        if (!fragments.length) {
          cell.textContent = '—';
          cell.classList.add('ai-compare-missing');
          cell.setAttribute('aria-label', index === 0 ? 'Нет исходного предложения' : 'Нет предложения в новом варианте');
        }
        grid.append(cell);
      }
    }
    if (!visible.length || visible.length > 2000) {
      const notice = doc.createElement('p');
      notice.className = 'ai-compare-limit';
      notice.textContent = visible.length ? 'Показаны первые 2000 строк сравнения.' : 'Изменений в тексте нет.';
      grid.append(notice);
    }
    return grid;
  };
})();
