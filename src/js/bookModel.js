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
  const meta = {
    title: 'Sin mirar al frente',
    subtitle: '',
    author: '',
    dedication: '',
    quote: ''
  };
  const chapters = [];

  const chapRe = /^(?:#{1,2}\s*)?(?:CAP[IÍ]TULO|PROLOGO|PR[ÓO]LOGO|EP[IÍ]LOGO)\b(.*)$/i;
  const povRe = /^\[?\s*POV\s*:\s*([^\]\n]+?)\s*\]?$/i;
  const sceneRe = /^(?:\*\s*\*\s*\*|---|===+|—\s*—\s*—)\s*$/;
  const metaRe = /^(TITULO|TÍTULO|SUBTITULO|SUBTÍTULO|AUTOR|DEDICATORIA|CITA|EPIGRAFE|EPÍGRAFE)\s*:\s*(.+)$/i;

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
        else if (key === 'DEDICATORIA') meta.dedication = val;
        else if (key === 'CITA' || key === 'EPIGRAFE') meta.quote = val;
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
  if (meta.dedication) out.push(`DEDICATORIA: ${meta.dedication}`);
  if (meta.quote) out.push(`CITA: ${meta.quote}`);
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
  if (meta.dedication) out.push(`DEDICATORIA: ${meta.dedication}`);
  if (meta.quote) out.push(`CITA: ${meta.quote}`);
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
    meta: book.meta || { title: 'Sin mirar al frente', subtitle: '', author: '' }
  });

  if (book.chapters.length > 0) {
    pages.push({
      kind: 'prelim',
      pageNum: 2,
      chapterId: null,
      meta: book.meta || { title: 'Sin mirar al frente', subtitle: '', author: '' }
    });
    pages.push({
      kind: 'toc',
      pageNum: 3,
      chapterId: null,
      meta: book.meta || { title: 'Sin mirar al frente', subtitle: '', author: '' },
      entries: []
    });
  }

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
      const prevBlk = idx > 0 ? blocks[idx - 1] : null;
      const isTrailingPovAfterScene = blk.type === 'pov' && prevBlk && prevBlk.type === 'scene';
      const weight = blk.type === 'para' ? (blk.text || '').length + 60 : 90;
      const lastBlk = curBlocks.length > 0 ? curBlocks[curBlocks.length - 1] : null;
      const lastWasHeader = lastBlk && (lastBlk.type === 'pov' || lastBlk.type === 'scene');
      const dividerNearEnd = (blk.type === 'scene' || (blk.type === 'pov' && !isTrailingPovAfterScene)) && curChars > charsPerPage * 0.72;
      const wouldOverflow = curBlocks.length > 0 && !isTrailingPovAfterScene && (curChars + weight > charsPerPage || dividerNearEnd);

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

  if (book.chapters.length > 0 && pages[2] && pages[2].kind === 'toc') {
    pages[2].entries = book.chapters.map(ch => {
      const startIdx = chapterStartPage[ch.id] ?? 0;
      return {
        id: ch.id,
        num: ch.num,
        title: ch.title,
        startIdx,
        pageNum: startIdx + 1
      };
    });
  }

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

export function isPageLocked(page) {
  if (!page || page.kind !== 'chapter') return false;
  const blocks = Array.isArray(page.blocks) ? page.blocks : [];
  return blocks.length > 0 && blocks.every(b => Boolean(b.locked));
}

export function isChapterLocked(ch) {
  const blocks = ch && Array.isArray(ch.blocks) ? ch.blocks : [];
  return blocks.length > 0 && blocks.every(b => Boolean(b.locked));
}

export function setPageRangeLocked(book, pagesCache, fromPageNum, toPageNum, lockedValue) {
  if (!book || !Array.isArray(book.chapters) || !Array.isArray(pagesCache)) return;
  const lo = Math.max(1, Math.min(fromPageNum, toPageNum));
  const hi = Math.min(pagesCache.length, Math.max(fromPageNum, toPageNum));
  const targetBlockIds = new Set();

  for (let i = lo - 1; i <= hi - 1; i++) {
    const pg = pagesCache[i];
    if (!pg || pg.kind !== 'chapter') continue;
    (pg.blocks || []).forEach(b => {
      if (b.id) targetBlockIds.add(b.id);
    });
  }

  book.chapters.forEach(ch => {
    (ch.blocks || []).forEach(b => {
      if (targetBlockIds.has(b.id)) {
        b.locked = Boolean(lockedValue);
      }
    });
  });
}

function formatPageNumberRanges(nums) {
  if (!nums.length) return 'Ninguna';
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

export function getVerificationSummary(pagesCache) {
  const verifiedNums = [];
  const editableNums = [];
  (pagesCache || []).forEach((p, idx) => {
    if (p.kind !== 'chapter') return;
    const pNum = p.pageNum || (idx + 1);
    if (isPageLocked(p)) verifiedNums.push(pNum);
    else editableNums.push(pNum);
  });
  return {
    verifiedPagesText: formatPageNumberRanges(verifiedNums),
    editablePagesText: formatPageNumberRanges(editableNums),
    verifiedCount: verifiedNums.length,
    totalChapterPages: verifiedNums.length + editableNums.length
  };
}

export function buildAiRevisionPackage(book, pagesCache, boardState) {
  const meta = (book && book.meta) || {};
  const title = meta.title || 'Novela';
  const summary = getVerificationSummary(pagesCache);
  const anns = (book && Array.isArray(book.annotations)) ? book.annotations : [];

  const out = [
    `# PAQUETE DE REVISION Y REGENERACION PARA IA - ${title}`,
    '',
    '## INSTRUCCIONES ESTRICTAS',
    '- NO reescribir, resumir ni alterar ningun bloque marcado como `[VERIFICADO - NO TOCAR]`.',
    '- Regenerar o corregir UNICAMENTE los bloques marcados como `[EDITABLE]` aplicando las anotaciones indicadas y los post-its de la pizarra.',
    '- Revisar y corregir faltas de ortografia, tildes, puntuacion (incluidos signos de apertura ¿ y ¡) y erratas tipograficas en todos los bloques `[EDITABLE]`.',
    '',
    '## ESTADO DE PAGINAS',
    `- Paginas verificadas (CONGELADAS, NO TOCAR): ${summary.verifiedPagesText} (${summary.verifiedCount}/${summary.totalChapterPages})`,
    `- Paginas editables (ABIERTAS A CAMBIOS): ${summary.editablePagesText}`,
    ''
  ];

  // Map blockId -> pageNum for quick reference
  const blockPageMap = new Map();
  (pagesCache || []).forEach(pg => {
    if (pg.kind !== 'chapter') return;
    (pg.blocks || []).forEach(b => {
      if (b.id) blockPageMap.set(b.id, pg.pageNum);
    });
  });

  out.push(`## ANOTACIONES Y CORRECCIONES (${anns.length})`);
  if (!anns.length) {
    out.push('- Sin anotaciones registradas.');
  } else {
    anns.forEach((a, idx) => {
      const pgLabel = a.blockId && blockPageMap.has(a.blockId) ? `Pag. ${blockPageMap.get(a.blockId)}` : 'Capitulo';
      out.push(`${idx + 1}. **${a.chapterTitle || 'General'} (${pgLabel})**`);
      if (a.quote) out.push(`   - Cita: "${a.quote}"`);
      out.push(`   - Observacion: ${a.note ? a.note : '(sin observacion)'}`);
    });
  }
  out.push('');

  out.push('## CONTENIDO DEL LIBRO POR BLOQUES (VERIFICADO VS EDITABLE)');
  (book && Array.isArray(book.chapters) ? book.chapters : []).forEach(ch => {
    const chHeading = ch.title ? `${ch.num}: ${ch.title}` : ch.num;
    out.push(`### ${chHeading}`);
    const blocks = ch.blocks || [];
    let currentState = null;

    blocks.forEach(b => {
      const stateTag = b.locked ? 'VERIFICADO - NO TOCAR' : 'EDITABLE';
      if (stateTag !== currentState) {
        currentState = stateTag;
        out.push(`#### [${currentState}]`);
      }
      if (b.type === 'pov') out.push(`POV: ${b.name || ''}`);
      else if (b.type === 'scene') out.push('***');
      else if (b.type === 'para') out.push(b.text || '');
      out.push('');
    });
  });

  out.push('## POSITS ACTUALES DE LA PIZARRA');
  if (boardState && Array.isArray(boardState.boards)) {
    boardState.boards.forEach(b => {
      out.push(`### Pizarra: ${b.name}${b.subtitle ? ' (' + b.subtitle + ')' : ''}`);
      (b.columns || []).forEach(col => {
        const cards = (b.cards || []).filter(c => c.col === col.id);
        if (!cards.length) return;
        out.push(`#### Columna: ${col.title}`);
        let noteIdx = 0;
        cards.forEach(c => {
          if (c.type === 'chapter') {
            out.push(`##### [CAPITULO]: ${c.title || 'Capitulo sin nombre'}`);
            noteIdx = 0;
            return;
          }
          noteIdx++;
          const povTxt = Array.isArray(c.pov) && c.pov.length
            ? ` [POV: ${c.pov.map(k => (k === 'W' ? 'Williams' : 'Evelyn')).join(' -> ')}]`
            : '';
          out.push(`${noteIdx}. **${c.title || 'Sin titulo'}**${povTxt}`);
          if (c.body && c.body.trim()) {
            c.body.split('\n').forEach(line => out.push(`   ${line}`));
          }
        });
        out.push('');
      });
    });
  } else {
    out.push('- Sin datos de pizarra disponibles.');
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const UNAMBIGUOUS_ES_TYPOS = [
  ['tambien', 'también'],
  ['despues', 'después'],
  ['ademas', 'además'],
  ['asi', 'así'],
  ['aqui', 'aquí'],
  ['alli', 'allí'],
  ['alla', 'allá'],
  ['enserio', 'en serio'],
  ['atraves', 'a través'],
  ['porfavor', 'por favor'],
  ['jamas', 'jamás'],
  ['detras', 'detrás'],
  ['facil', 'fácil'],
  ['dificil', 'difícil'],
  ['rapido', 'rápido'],
  ['rapida', 'rápida'],
  ['unico', 'único'],
  ['unica', 'única'],
  ['ultimo', 'último'],
  ['ultima', 'última'],
  ['proximo', 'próximo'],
  ['proxima', 'próxima'],
  ['miercoles', 'miércoles'],
  ['sabado', 'sábado'],
  ['musica', 'música'],
  ['atencion', 'atención'],
  ['habitacion', 'habitación'],
  ['educacion', 'educación'],
  ['corazon', 'corazón'],
  ['razon', 'razón'],
  ['expresion', 'expresión'],
  ['situacion', 'situación'],
  ['sensacion', 'sensación'],
  ['conversacion', 'conversación'],
  ['explicacion', 'explicación'],
  ['decision', 'decisión'],
  ['ocasion', 'ocasión'],
  ['quiza', 'quizá'],
  ['algun', 'algún'],
  ['ningun', 'ningún'],
  ['segun', 'según'],
  ['comun', 'común'],
  ['dias', 'días'],
  ['tenia', 'tenía'],
  ['habia', 'había'],
  ['sabia', 'sabía'],
  ['podia', 'podía'],
  ['queria', 'quería'],
  ['decia', 'decía'],
  ['venia', 'venía'],
  ['salia', 'salía'],
  ['sentia', 'sentía'],
  ['reia', 'reía'],
  ['construyo', 'construyó'],
  ['pense', 'pensé'],
  ['mire', 'miré'],
  ['senti', 'sentí'],
  ['volvi', 'volví']
];

function preserveWordCase(orig, replacement) {
  if (!orig) return replacement;
  if (orig === orig.toUpperCase()) return replacement.toUpperCase();
  if (orig[0] === orig[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export function findSpellingIssues(book, pagesCache) {
  const issues = [];
  if (!book || !Array.isArray(book.chapters)) return issues;

  const blockPageMap = new Map();
  (pagesCache || []).forEach(pg => {
    if (pg.kind !== 'chapter') return;
    (pg.blocks || []).forEach(b => {
      if (b.id) blockPageMap.set(b.id, pg.pageNum);
    });
  });

  const typoMap = new Map(UNAMBIGUOUS_ES_TYPOS);
  const typoWordsPattern = UNAMBIGUOUS_ES_TYPOS.map(([w]) => w).join('|');
  const wordRe = new RegExp(`(?<![\\p{L}\\p{N}])(${typoWordsPattern})(?![\\p{L}\\p{N}])`, 'giu');
  const dupWordRe = /\b(el|la|los|las|de|en|que|y|a|un|una|con|por|para|se)\s+\1\b/giu;
  const dblSpaceRe = / {2,}/g;

  book.chapters.forEach(ch => {
    const chLabel = ch.title ? `${ch.num}: ${ch.title}` : ch.num;
    (ch.blocks || []).forEach(b => {
      if (b.type !== 'para' || b.locked || !b.text) return;
      const pgNum = blockPageMap.get(b.id) || 1;
      const txt = b.text;

      let m;
      wordRe.lastIndex = 0;
      while ((m = wordRe.exec(txt)) !== null) {
        const found = m[0];
        const fix = preserveWordCase(found, typoMap.get(found.toLowerCase()) || found);
        if (fix !== found) {
          const ctxStart = Math.max(0, m.index - 18);
          const ctxEnd = Math.min(txt.length, m.index + found.length + 18);
          issues.push({
            id: 'sp_' + issues.length + '_' + b.id,
            chapterId: ch.id,
            chapterLabel: chLabel,
            blockId: b.id,
            pageNum: pgNum,
            kind: 'tilde',
            found,
            suggestion: fix,
            context: txt.slice(ctxStart, ctxEnd)
          });
        }
      }

      dupWordRe.lastIndex = 0;
      while ((m = dupWordRe.exec(txt)) !== null) {
        issues.push({
          id: 'sp_' + issues.length + '_' + b.id,
          chapterId: ch.id,
          chapterLabel: chLabel,
          blockId: b.id,
          pageNum: pgNum,
          kind: 'duplicada',
          found: m[0],
          suggestion: m[1],
          context: txt.slice(Math.max(0, m.index - 16), Math.min(txt.length, m.index + m[0].length + 16))
        });
      }

      if (dblSpaceRe.test(txt)) {
        issues.push({
          id: 'sp_' + issues.length + '_' + b.id,
          chapterId: ch.id,
          chapterLabel: chLabel,
          blockId: b.id,
          pageNum: pgNum,
          kind: 'espacios',
          found: '  ',
          suggestion: ' ',
          context: 'Espacios dobles detectados en este parrafo'
        });
      }
    });
  });

  return issues;
}

export function applySpellingIssueFix(book, issue) {
  if (!book || !issue) return false;
  const ch = (book.chapters || []).find(c => c.id === issue.chapterId);
  if (!ch) return false;
  const blk = (ch.blocks || []).find(b => b.id === issue.blockId);
  if (!blk || !blk.text || blk.locked) return false;

  if (issue.kind === 'espacios') {
    const next = blk.text.replace(/ {2,}/g, ' ');
    if (next === blk.text) return false;
    blk.text = next;
    return true;
  }

  const escaped = issue.found.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u');
  const next = blk.text.replace(rx, issue.suggestion);
  if (next === blk.text) return false;
  blk.text = next;
  return true;
}
