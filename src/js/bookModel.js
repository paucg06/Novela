export function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function uidBook(p = 'bk') {
  return p + '_' + Math.random().toString(36).slice(2, 9);
}

export function parseBookTxt(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const meta = { title: 'Mi Novela', subtitle: '', author: '' };
  const chapters = [];

  const chapRe = /^(?:#{1,2}\s*)?(?:CAP[IÍ]TULO|PROLOGO|PR[ÓO]LOGO|EP[IÍ]LOGO)\b(.*)$/i;
  const povRe = /^\[?\s*POV\s*:\s*([^\]\n]+?)\s*\]?$/i;
  const sceneRe = /^(?:\*\s*\*\s*\*|---|===+|—\s*—\s*—)\s*$/;
  const metaRe = /^(TITULO|TÍTULO|SUBTITULO|SUBTÍTULO|AUTOR)\s*:\s*(.+)$/i;

  let currentChapter = null;
  let inHeader = true;
  let i = 0;

  const ensureChapter = () => {
    if (!currentChapter) {
      currentChapter = {
        id: uidBook('ch'),
        num: 'INICIO',
        title: '',
        blocks: []
      };
      chapters.push(currentChapter);
    }
    return currentChapter;
  };

  while (i < lines.length) {
    const line = lines[i].trim();

    if (inHeader) {
      const mMeta = metaRe.exec(line);
      if (mMeta) {
        const key = mMeta[1].toUpperCase().replace('Í', 'I').replace('Ú', 'U');
        const val = mMeta[2].trim();
        if (key === 'TITULO') meta.title = val;
        else if (key === 'SUBTITULO') meta.subtitle = val;
        else if (key === 'AUTOR') meta.author = val;
        i++;
        continue;
      }
      if (!line || sceneRe.test(line)) {
        i++;
        continue;
      }
      inHeader = false;
    }

    if (!line) {
      i++;
      continue;
    }

    if (line.startsWith('===')) {
      i++;
      continue;
    }

    if (chapRe.test(line)) {
      const fullChap = line.replace(/^#{1,2}\s*/, '').trim();
      let chapNum = fullChap;
      let chapTitle = '';

      if (fullChap.includes(':')) {
        const idx = fullChap.indexOf(':');
        chapNum = fullChap.slice(0, idx).trim();
        chapTitle = fullChap.slice(idx + 1).trim();
      } else if (fullChap.includes('—')) {
        const idx = fullChap.indexOf('—');
        chapNum = fullChap.slice(0, idx).trim();
        chapTitle = fullChap.slice(idx + 1).trim();
      } else if (fullChap.includes(' - ')) {
        const idx = fullChap.indexOf(' - ');
        chapNum = fullChap.slice(0, idx).trim();
        chapTitle = fullChap.slice(idx + 3).trim();
      } else {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length) {
          const nxt = lines[j].trim();
          if (
            nxt.length < 75 &&
            !nxt.startsWith('—') &&
            !nxt.startsWith('-') &&
            !nxt.startsWith('[') &&
            !nxt.startsWith('*') &&
            !povRe.test(nxt) &&
            !sceneRe.test(nxt) &&
            !nxt.endsWith('.')
          ) {
            chapTitle = nxt;
            i = j;
          }
        }
      }

      currentChapter = {
        id: uidBook('ch'),
        num: chapNum.toUpperCase(),
        title: chapTitle,
        blocks: []
      };
      chapters.push(currentChapter);

      let k = i + 1;
      while (k < lines.length && !lines[k].trim()) k++;
      if (k < lines.length) {
        const mPov = povRe.exec(lines[k].trim());
        if (mPov) {
          currentChapter.blocks.push({ id: uidBook('b'), type: 'pov', name: mPov[1].trim() });
          i = k;
        }
      }

      i++;
      continue;
    }

    const mPov = povRe.exec(line);
    if (mPov) {
      ensureChapter().blocks.push({ id: uidBook('b'), type: 'pov', name: mPov[1].trim() });
      i++;
      continue;
    }

    if (sceneRe.test(line)) {
      ensureChapter().blocks.push({ id: uidBook('b'), type: 'scene' });
      i++;
      continue;
    }

    const normalized = line.startsWith('- ') ? '—' + line.slice(2) : line;
    ensureChapter().blocks.push({ id: uidBook('b'), type: 'para', text: normalized });
    i++;
  }

  return {
    updatedAt: new Date().toISOString(),
    meta,
    chapters,
    annotations: []
  };
}

export function serializeBookToTxt(book) {
  const out = [];
  const meta = (book && book.meta) || {};
  if (meta.title) out.push(`TITULO: ${meta.title}`);
  if (meta.subtitle) out.push(`SUBTITULO: ${meta.subtitle}`);
  if (meta.author) out.push(`AUTOR: ${meta.author}`);
  if (out.length) out.push('');

  (book && Array.isArray(book.chapters) ? book.chapters : []).forEach(ch => {
    const heading = ch.title ? `${ch.num}: ${ch.title}` : ch.num;
    out.push(heading);
    (ch.blocks || []).forEach(b => {
      if (b.type === 'pov') out.push(`POV: ${b.name}`);
      else if (b.type === 'scene') out.push('');
      else if (b.type === 'para' && b.text) out.push(b.text);
      if (b.type === 'scene') out.push('***');
    });
    out.push('');
  });

  // Clean double blanks around ***
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n\n\*\*\*\n/g, '\n***\n\n')
    .replace(/POV: ([^\n]+)\n([^\n])/g, 'POV: $1\n\n$2')
    .replace(/(CAP[IÍ]TULO[^\n]*)\n(?!POV:)/gi, '$1\n\n')
    .replace(/\.([^\n]+)\n(?=[A-ZÁÉÍÓÚÑ—])/g, '.$1\n\n')
    .trim() + '\n';
}

export function serializeChapterCleanTxt(book) {
  const out = [];
  const meta = (book && book.meta) || {};
  if (meta.title) out.push(`TITULO: ${meta.title}`);
  if (meta.subtitle) out.push(`SUBTITULO: ${meta.subtitle}`);
  if (meta.author) out.push(`AUTOR: ${meta.author}`);
  if (out.length) out.push('');

  (book && Array.isArray(book.chapters) ? book.chapters : []).forEach(ch => {
    out.push(ch.title ? `${ch.num}: ${ch.title}` : ch.num);
    (ch.blocks || []).forEach(b => {
      if (b.type === 'pov') {
        out.push(`POV: ${b.name}`);
        out.push('');
      } else if (b.type === 'scene') {
        out.push('***');
        out.push('');
      } else if (b.type === 'para') {
        out.push(b.text);
        out.push('');
      }
    });
  });

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function paginateBook(book, charsPerPage = 1400) {
  const pages = [];
  const chapterStartPage = {};

  if (!book || !Array.isArray(book.chapters)) {
    return { pages: [{ kind: 'cover', pageNum: 1, meta: (book && book.meta) || {} }], chapterStartPage };
  }

  pages.push({
    kind: 'cover',
    pageNum: 1,
    chapterId: null,
    meta: book.meta || { title: 'Mi Novela', subtitle: '', author: '' }
  });

  book.chapters.forEach((ch, chIdx) => {
    const chLabel = ch.title ? `${ch.num}: ${ch.title}` : ch.num;
    chapterStartPage[ch.id] = pages.length;

    const blocks = Array.isArray(ch.blocks) ? ch.blocks : [];
    if (!blocks.length) {
      pages.push({
        kind: 'chapter',
        pageNum: pages.length + 1,
        chapterId: ch.id,
        chapterIndex: chIdx,
        chapterNum: ch.num,
        chapterTitle: ch.title || '',
        chapterLabel: chLabel,
        activePov: '',
        startBlockIdx: 0,
        endBlockIdx: 0,
        blocks: []
      });
      return;
    }

    let curBlocks = [];
    let curChars = 0;
    let startIdx = 0;
    let runningPov = '';
    let pageStartPov = '';

    blocks.forEach((blk, idx) => {
      const weight = blk.type === 'para' ? (blk.text || '').length + 60 : 80;
      const wouldOverflow = curBlocks.length > 0 && curChars + weight > charsPerPage && blk.type !== 'pov';
      // Avoid trailing POV or scene header alone at bottom of page
      const lastWasHeader = curBlocks.length > 0 && curBlocks[curBlocks.length - 1].type === 'pov';

      if (wouldOverflow && !lastWasHeader) {
        pages.push({
          kind: 'chapter',
          pageNum: pages.length + 1,
          chapterId: ch.id,
          chapterIndex: chIdx,
          chapterNum: ch.num,
          chapterTitle: ch.title || '',
          chapterLabel: chLabel,
          activePov: pageStartPov,
          startBlockIdx: startIdx,
          endBlockIdx: idx,
          blocks: curBlocks
        });
        curBlocks = [];
        curChars = 0;
        startIdx = idx;
        pageStartPov = runningPov;
      }

      if (blk.type === 'pov') {
        runningPov = blk.name || '';
        if (!curBlocks.length) pageStartPov = runningPov;
      }

      curBlocks.push(blk);
      curChars += weight;
    });

    if (curBlocks.length) {
      pages.push({
        kind: 'chapter',
        pageNum: pages.length + 1,
        chapterId: ch.id,
        chapterIndex: chIdx,
        chapterNum: ch.num,
        chapterTitle: ch.title || '',
        chapterLabel: chLabel,
        activePov: pageStartPov,
        startBlockIdx: startIdx,
        endBlockIdx: blocks.length,
        blocks: curBlocks
      });
    }
  });

  return { pages, chapterStartPage };
}

function tokenizeInline(rawText) {
  const tokenRe = /(\*\*[^*\n]+?\*\*|##[^#\n]+?##|\*[^*\n]+?\*|__[^_\n]+?__)/g;
  const segments = [];
  let last = 0;
  let m;

  while ((m = tokenRe.exec(rawText)) !== null) {
    if (m.index > last) {
      segments.push({ text: rawText.slice(last, m.index), bold: false, italic: false });
    }
    const tok = m[0];
    if (tok.startsWith('**') || tok.startsWith('##')) {
      segments.push({ text: tok.slice(2, -2), bold: true, italic: false });
    } else {
      segments.push({ text: tok.slice(1, -1), bold: false, italic: true });
    }
    last = m.index + tok.length;
  }
  if (last < rawText.length) {
    segments.push({ text: rawText.slice(last), bold: false, italic: false });
  }
  return segments;
}

export function renderParagraphWithHighlights(rawText, annotationsForBlock = []) {
  const segments = tokenizeInline(String(rawText || ''));
  const plain = segments.map(s => s.text).join('');

  if (!annotationsForBlock.length) {
    return segments.map(s => {
      let html = escHtml(s.text);
      if (s.bold) html = `<strong>${html}</strong>`;
      if (s.italic) html = `<em>${html}</em>`;
      return html;
    }).join('');
  }

  // Map each character index in plain text to annotation IDs (outermost wins cleanly without nesting breaks)
  const annAt = new Array(plain.length).fill('');
  annotationsForBlock.forEach(ann => {
    const q = String(ann.quote || '').trim();
    if (!q) return;
    const idx = plain.indexOf(q);
    if (idx !== -1) {
      for (let pos = idx; pos < idx + q.length && pos < annAt.length; pos++) {
        if (!annAt[pos]) annAt[pos] = ann.id;
      }
    }
  });

  const out = [];
  let cursor = 0;

  segments.forEach(seg => {
    const segLen = seg.text.length;
    let i = 0;
    while (i < segLen) {
      const curAnn = annAt[cursor + i];
      let j = i + 1;
      while (j < segLen && annAt[cursor + j] === curAnn) j++;

      let chunk = escHtml(seg.text.slice(i, j));
      if (seg.bold) chunk = `<strong>${chunk}</strong>`;
      if (seg.italic) chunk = `<em>${chunk}</em>`;
      if (curAnn) {
        chunk = `<mark class="book-hl" data-ann-id="${escHtml(curAnn)}">${chunk}</mark>`;
      }
      out.push(chunk);
      i = j;
    }
    cursor += segLen;
  });

  return out.join('');
}

export function buildAnnotationsExport(book) {
  const title = (book && book.meta && book.meta.title) || 'Libro';
  const anns = (book && Array.isArray(book.annotations)) ? book.annotations : [];
  if (!anns.length) return `# Anotaciones de ${title}\n\nNo hay anotaciones guardadas todavia.\n`;

  const lines = [`# Anotaciones y correcciones - ${title}`, `Total: ${anns.length}`, ''];
  const byChap = new Map();
  anns.forEach(a => {
    const key = a.chapterTitle || 'General';
    if (!byChap.has(key)) byChap.set(key, []);
    byChap.get(key).push(a);
  });

  byChap.forEach((list, chapLabel) => {
    lines.push(`## ${chapLabel}`);
    list.forEach((a, idx) => {
      lines.push(`${idx + 1}.`);
      if (a.quote) lines.push(`   - Texto subrayado: "${a.quote}"`);
      lines.push(`   - Observacion: ${a.note ? a.note : '(sin observacion escrita)'}`);
    });
    lines.push('');
  });

  return lines.join('\n');
}
