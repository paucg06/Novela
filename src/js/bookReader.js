import {
  escHtml,
  parseBookTxt,
  serializeChapterCleanTxt,
  paginateBook,
  renderParagraphWithHighlights,
  buildAnnotationsExport,
  isPageLocked,
  isChapterLocked,
  setPageRangeLocked,
  getVerificationSummary,
  buildAiRevisionPackage
} from './bookModel.js';
import {
  normalizeBookState,
  readLocalBook,
  writeLocalBook,
  readBookIDB
} from './storage.js';
import { fetchRepoBook, pushRepoBook } from './githubSync.js';

const CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

function uidAnn() {
  return 'ann_' + Math.random().toString(36).slice(2, 9);
}

export function createBookReader({ openGhModal, updateSavePill, getBoardState }) {
  const container = document.getElementById('book-view');
  let bookState = null;
  let pagesCache = [];
  let chapterStartMap = {};
  let currentPageIdx = 0;
  let flipDir = ''; // 'next' | 'prev' | ''
  let showToc = window.innerWidth >= 1040;
  let showNotes = window.innerWidth >= 920;
  let showRangeBar = false;
  let notesFilter = 'page'; // 'page' | 'chapter' | 'all'
  let isEditingPage = false;
  let activeAnnId = null;
  let pendingSelection = null; // { chapterId, chapterTitle, blockId, quote }
  let exportMode = null; // null | 'ai' | 'notes' | 'txt'
  let isOpen = false;
  let touchStartX = null;
  let touchStartY = null;
  let selTimer = null;

  function saveBookLocal() {
    if (!bookState) return;
    bookState.updatedAt = new Date().toISOString();
    writeLocalBook(bookState);
  }

  function repaginate() {
    if (!bookState) {
      pagesCache = [];
      chapterStartMap = {};
      return;
    }
    const res = paginateBook(bookState, window.innerWidth < 640 ? 1150 : 1450);
    pagesCache = res.pages;
    chapterStartMap = res.chapterStartPage;
    if (currentPageIdx >= pagesCache.length) {
      currentPageIdx = Math.max(0, pagesCache.length - 1);
    }
  }

  async function ensureBookLoaded() {
    if (bookState) return;
    const local = readLocalBook();
    if (local) {
      bookState = local;
    } else {
      const idbRaw = await readBookIDB();
      if (idbRaw) {
        try {
          const parsed = normalizeBookState(JSON.parse(idbRaw));
          if (parsed) bookState = parsed;
        } catch (e) {}
      }
    }

    const remoteRaw = await fetchRepoBook();
    const remote = normalizeBookState(remoteRaw);
    if (remote) {
      const localT = bookState ? (Date.parse(bookState.updatedAt || 0) || 0) : 0;
      const remoteT = Date.parse(remote.updatedAt || 0) || 0;
      if (!bookState || remoteT > localT) {
        bookState = remote;
        writeLocalBook(bookState);
      }
    }

    if (!bookState) {
      bookState = {
        updatedAt: new Date().toISOString(),
        meta: { title: 'Mi Novela', subtitle: 'Sube un archivo TXT para comenzar', author: '' },
        chapters: [],
        annotations: []
      };
    }
    repaginate();
  }

  function getAnnotationPageIdx(ann) {
    if (!ann || !ann.chapterId) return 0;
    for (let i = 0; i < pagesCache.length; i++) {
      const p = pagesCache[i];
      if (p.chapterId !== ann.chapterId) continue;
      if (!ann.blockId) return i;
      if ((p.blocks || []).some(b => b.id === ann.blockId)) return i;
    }
    return chapterStartMap[ann.chapterId] ?? 0;
  }

  function goToPage(idx, dir = '') {
    if (!pagesCache.length) return;
    const clamped = Math.max(0, Math.min(pagesCache.length - 1, idx));
    if (clamped === currentPageIdx && !dir) return;
    flipDir = dir || (clamped > currentPageIdx ? 'next' : 'prev');
    currentPageIdx = clamped;
    isEditingPage = false;
    pendingSelection = null;
    render();
  }

  function getPageTextForEdit(page) {
    return (page.blocks || []).map(b => {
      if (b.type === 'pov') return `POV: ${b.name}`;
      if (b.type === 'scene') return '***';
      return b.text || '';
    }).join('\n\n');
  }

  function applyEditedPage(rawText) {
    const page = pagesCache[currentPageIdx];
    if (!page || page.kind !== 'chapter' || !bookState) return;
    const ch = bookState.chapters.find(c => c.id === page.chapterId);
    if (!ch) return;

    const existingBlocks = page.blocks || [];
    const rawParas = String(rawText || '')
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map(s => s.trim())
      .filter(Boolean);

    const newSlice = rawParas.map((chunk, i) => {
      const prev = existingBlocks[i];
      const keepId = prev ? prev.id : ('b_' + Math.random().toString(36).slice(2, 9));
      const mPov = /^\[?\s*POV\s*:\s*([^\]\n]+?)\s*\]?$/i.exec(chunk);
      if (mPov) return { id: keepId, type: 'pov', name: mPov[1].trim() };
      if (/^(?:\*\s*\*\s*\*|---|===+|—\s*—\s*—)$/.test(chunk)) return { id: keepId, type: 'scene' };
      return { id: keepId, type: 'para', text: chunk.replace(/\n+/g, ' ') };
    });

    ch.blocks.splice(page.startBlockIdx, page.endBlockIdx - page.startBlockIdx, ...newSlice);
    isEditingPage = false;
    saveBookLocal();
    repaginate();
    render();
  }

  function readSelectionInBook() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const quote = sel.toString().replace(/\s+/g, ' ').trim();
    if (!quote || quote.length < 2) return null;

    const bodyEl = container.querySelector('.book-page-body');
    if (!bodyEl) return null;
    const range = sel.getRangeAt(0);
    if (!bodyEl.contains(range.commonAncestorContainer)) {
      const anchorIn = bodyEl.contains(sel.anchorNode);
      if (!anchorIn) return null;
    }

    let node = range.startContainer;
    while (node && node.nodeType !== 1) node = node.parentNode;
    const paraEl = node ? node.closest('[data-block-id]') : null;
    const blockId = paraEl ? paraEl.getAttribute('data-block-id') : '';

    const page = pagesCache[currentPageIdx];
    if (!page || page.kind !== 'chapter') return null;
    return {
      chapterId: page.chapterId,
      chapterTitle: page.chapterLabel,
      blockId,
      quote
    };
  }

  function updateSelectionBar() {
    if (isEditingPage || !isOpen) return;
    pendingSelection = readSelectionInBook();
    const bar = document.getElementById('bk-sel-bar');
    if (!bar) return;
    if (pendingSelection) {
      const preview = document.getElementById('bk-sel-quote');
      if (preview) {
        const q = pendingSelection.quote;
        preview.textContent = q.length > 52 ? `"${q.slice(0, 52)}..."` : `"${q}"`;
      }
      bar.classList.remove('hidden');
    } else {
      bar.classList.add('hidden');
    }
  }

  function addAnnotationFromSelection() {
    const sel = pendingSelection || readSelectionInBook();
    if (!sel || !bookState) return;
    const ann = {
      id: uidAnn(),
      chapterId: sel.chapterId,
      chapterTitle: sel.chapterTitle,
      blockId: sel.blockId,
      quote: sel.quote,
      note: '',
      createdAt: new Date().toISOString()
    };
    bookState.annotations.push(ann);
    activeAnnId = ann.id;
    showNotes = true;
    pendingSelection = null;
    try { window.getSelection()?.removeAllRanges(); } catch (e) {}
    saveBookLocal();
    render();
    requestAnimationFrame(() => {
      const ta = container.querySelector(`textarea[data-ann-note="${ann.id}"]`);
      if (ta) {
        ta.focus();
        ta.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  }

  function addChapterNote() {
    if (!bookState) return;
    const page = pagesCache[currentPageIdx];
    const chId = (page && page.chapterId) || (bookState.chapters[0] && bookState.chapters[0].id) || '';
    const chLabel = (page && page.chapterLabel) || 'General';
    const ann = {
      id: uidAnn(),
      chapterId: chId,
      chapterTitle: chLabel,
      blockId: '',
      quote: '',
      note: '',
      createdAt: new Date().toISOString()
    };
    bookState.annotations.push(ann);
    activeAnnId = ann.id;
    showNotes = true;
    saveBookLocal();
    render();
    requestAnimationFrame(() => {
      const ta = container.querySelector(`textarea[data-ann-note="${ann.id}"]`);
      if (ta) ta.focus();
    });
  }

  async function handleCloudSaveBook() {
    if (!bookState) return;
    const btn = document.getElementById('bk-cloud-save');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Guardando...';
    }
    saveBookLocal();
    const res = await pushRepoBook(bookState);
    if (btn) {
      btn.disabled = false;
      btn.textContent = res.ok ? 'Guardado' : 'Guardar';
      if (res.ok) {
        setTimeout(() => { if (document.body.contains(btn)) btn.textContent = 'Guardar'; }, 1800);
      }
    }
    if (res.ok) {
      bookState.updatedAt = res.updatedAt;
      writeLocalBook(bookState);
      if (updateSavePill) updateSavePill('Libro guardado');
      return;
    }
    if (res.reason === 'NO_TOKEN') {
      openGhModal('Pega tu Token de GitHub para guardar el libro y anotaciones en el repositorio.');
    } else {
      openGhModal(`Error al guardar libro: ${res.message || 'revisa tu conexion o token'}`);
    }
  }

  function getFilteredAnnotations(page) {
    const all = (bookState && bookState.annotations) || [];
    if (notesFilter === 'all' || !page || page.kind === 'cover') return all;
    if (notesFilter === 'chapter') return all.filter(a => a.chapterId === page.chapterId);
    // 'page'
    const blockIds = new Set((page.blocks || []).map(b => b.id));
    return all.filter(a => a.chapterId === page.chapterId && (!a.blockId || blockIds.has(a.blockId)));
  }

  function render() {
    if (!isOpen) {
      container.classList.add('hidden');
      return;
    }
    container.classList.remove('hidden');

    if (!bookState || !pagesCache.length) {
      container.innerHTML = '<div style="padding:24px;color:#fff;">Cargando libro...</div>';
      return;
    }

    const page = pagesCache[currentPageIdx];
    const totalPages = pagesCache.length;
    const pageVerified = isPageLocked(page);
    if (pageVerified && isEditingPage) isEditingPage = false;
    const verSummary = getVerificationSummary(pagesCache);
    const allAnns = bookState.annotations || [];
    const visibleAnns = getFilteredAnnotations(page);
    const chapterAnnsCount = new Map();
    allAnns.forEach(a => {
      if (a.chapterId) chapterAnnsCount.set(a.chapterId, (chapterAnnsCount.get(a.chapterId) || 0) + 1);
    });

    const tocHtml = showToc ? `
      <aside class="book-toc">
        <div class="book-toc-head">
          <span>Capítulos (${verSummary.verifiedCount}/${verSummary.totalChapterPages} ok)</span>
          <button type="button" id="bk-toc-close" class="book-mini-btn">Cerrar</button>
        </div>
        <button type="button" data-bk-goto="0" class="book-toc-item ${currentPageIdx === 0 ? 'active' : ''}">
          <span>Portada</span>
          <span class="book-toc-pg">1</span>
        </button>
        ${(bookState.chapters || []).map(ch => {
          const startIdx = chapterStartMap[ch.id] ?? 0;
          const cnt = chapterAnnsCount.get(ch.id) || 0;
          const isCur = page.chapterId === ch.id;
          const chDone = isChapterLocked(ch);
          return `
            <button type="button" data-bk-goto="${startIdx}" class="book-toc-item ${isCur ? 'active' : ''}">
              <span class="book-toc-name">${escHtml(ch.num)}${ch.title ? ': ' + escHtml(ch.title) : ''}</span>
              <span class="book-toc-right">
                ${chDone ? `<span class="book-toc-check" title="Capitulo verificado">${CHECK_SVG}</span>` : ''}
                ${cnt ? `<span class="book-toc-badge">${cnt}</span>` : ''}
                <span class="book-toc-pg">${startIdx + 1}</span>
              </span>
            </button>
          `;
        }).join('')}
      </aside>
    ` : '';

    let sheetBodyHtml = '';
    if (page.kind === 'cover') {
      const m = page.meta || bookState.meta || {};
      sheetBodyHtml = `
        <div class="book-cover">
          <div class="book-cover-kicker">EDICIÓN DIGITAL DE LECTURA Y ANOTACIONES</div>
          <h1 class="book-cover-title">${escHtml(m.title || 'Mi Novela')}</h1>
          ${m.subtitle ? `<p class="book-cover-sub">${escHtml(m.subtitle)}</p>` : ''}
          ${m.author ? `<p class="book-cover-author">${escHtml(m.author)}</p>` : ''}
          <div class="book-cover-stats">
            <span>${(bookState.chapters || []).length} capítulos</span>
            <span>·</span>
            <span>${totalPages} páginas</span>
            <span>·</span>
            <span>${allAnns.length} anotaciones</span>
          </div>
          ${totalPages > 1 ? `<button type="button" id="bk-start-read" class="book-cover-btn">Abrir libro</button>` : '<p style="font-size:13px;color:#57534e;">Sube un archivo .txt arriba para empezar.</p>'}
        </div>
      `;
    } else if (isEditingPage) {
      sheetBodyHtml = `
        <div class="book-page-head">
          <span>${escHtml(page.chapterLabel)} (Editando)</span>
          <span>${page.activePov ? 'POV: ' + escHtml(page.activePov) : ''}</span>
        </div>
        <div class="book-edit-wrap">
          <p class="book-edit-hint">Edita los párrafos de esta página. Separa párrafos con una línea en blanco; usa <code>POV: Nombre</code> o <code>***</code> si aplica.</p>
          <textarea id="bk-page-editor-ta" class="book-edit-ta">${escHtml(getPageTextForEdit(page))}</textarea>
          <div class="book-edit-actions">
            <button type="button" id="bk-edit-cancel" class="book-btn">Cancelar</button>
            <button type="button" id="bk-edit-apply" class="book-btn primary">Aplicar cambios</button>
          </div>
        </div>
        <div class="book-page-foot">Página ${page.pageNum} de ${totalPages}</div>
      `;
    } else {
      const pageAnns = allAnns.filter(a => a.chapterId === page.chapterId && a.blockId && a.quote);
      const blocksHtml = (page.blocks || []).map(b => {
        if (b.type === 'pov') {
          return `<div class="book-pov-div">— ${escHtml(b.name || '')} —</div>`;
        }
        if (b.type === 'scene') {
          return `<div class="book-scene-div">* * *</div>`;
        }
        const bAnns = pageAnns.filter(a => a.blockId === b.id);
        return `<p class="book-para" data-block-id="${escHtml(b.id)}">${renderParagraphWithHighlights(b.text || '', bAnns)}</p>`;
      }).join('');

      sheetBodyHtml = `
        <div class="book-page-head">
          <span>${escHtml(page.chapterLabel)}</span>
          <div style="display:flex;align-items:center;gap:8px;">
            ${pageVerified ? `<span class="book-verified-pill">${CHECK_SVG}<span>Verificada · No reescribir</span></span>` : ''}
            <span>${page.activePov ? 'POV: ' + escHtml(page.activePov) : ''}</span>
          </div>
        </div>
        ${page.startBlockIdx === 0 ? `
          <div class="book-chap-banner">
            <div class="book-chap-num">${escHtml(page.chapterNum)}</div>
            ${page.chapterTitle ? `<h2 class="book-chap-title">${escHtml(page.chapterTitle)}</h2>` : ''}
          </div>
        ` : ''}
        <div class="book-page-body">${blocksHtml || '<p class="book-para" style="color:#78716c;">Página vacía.</p>'}</div>
        <div id="bk-sel-bar" class="book-sel-bar hidden">
          <span id="bk-sel-quote" class="book-sel-quote"></span>
          <button type="button" id="bk-add-sel-ann" class="book-btn primary">+ Anotar frase</button>
        </div>
        <div class="book-page-foot">Página ${page.pageNum} de ${totalPages}</div>
      `;
    }

    const notesHtml = showNotes ? `
      <aside class="book-notes-pane">
        <div class="book-notes-head">
          <strong>Anotaciones (${allAnns.length})</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" id="bk-add-chap-note" class="book-mini-btn accent">+ Nota cap.</button>
            <button type="button" id="bk-notes-close" class="book-mini-btn">Ocultar</button>
          </div>
        </div>
        <div class="book-notes-filters">
          <button type="button" data-bk-filter="page" class="book-filter-btn ${notesFilter === 'page' ? 'active' : ''}">Página</button>
          <button type="button" data-bk-filter="chapter" class="book-filter-btn ${notesFilter === 'chapter' ? 'active' : ''}">Capítulo</button>
          <button type="button" data-bk-filter="all" class="book-filter-btn ${notesFilter === 'all' ? 'active' : ''}">Todo (${allAnns.length})</button>
        </div>
        <div class="book-notes-list">
          ${visibleAnns.length ? visibleAnns.map(a => {
            const targetPg = getAnnotationPageIdx(a);
            return `
              <div class="book-note-card ${activeAnnId === a.id ? 'focused' : ''}" data-note-card="${escHtml(a.id)}">
                <div class="book-note-meta">
                  <button type="button" data-bk-jump-ann="${escHtml(a.id)}" class="book-jump-btn">${escHtml(a.chapterTitle || 'Nota')} · p.${targetPg + 1}</button>
                  <button type="button" data-bk-del-ann="${escHtml(a.id)}" class="book-del-btn" title="Borrar">Borrar</button>
                </div>
                ${a.quote ? `<div class="book-note-quote" data-bk-jump-ann="${escHtml(a.id)}">"${escHtml(a.quote)}"</div>` : ''}
                <textarea data-ann-note="${escHtml(a.id)}" rows="3" placeholder="Escribe aqui la observacion o cambio para este punto..." class="book-note-ta">${escHtml(a.note || '')}</textarea>
              </div>
            `;
          }).join('') : '<div class="book-notes-empty">Selecciona cualquier frase del libro y pulsa "+ Anotar frase" para añadir una observación aquí al lado.</div>'}
        </div>
      </aside>
    ` : '';

    const exportTextValue = exportMode === 'ai'
      ? buildAiRevisionPackage(bookState, pagesCache, getBoardState ? getBoardState() : null)
      : (exportMode === 'notes' ? buildAnnotationsExport(bookState) : serializeChapterCleanTxt(bookState));

    const exportModalHtml = exportMode ? `
      <div class="backdrop" id="bk-export-backdrop" style="z-index:85;">
        <div class="modal-box wide">
          <div class="modal-head">
            <h2>${exportMode === 'ai' ? 'Exportar paquete para IA' : (exportMode === 'notes' ? 'Exportar anotaciones' : 'Exportar libro TXT')}</h2>
            <button type="button" id="bk-exp-close" class="icon-btn">Cerrar</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button type="button" id="bk-exp-mode-ai" class="btn-secondary ${exportMode === 'ai' ? 'active' : ''}" style="flex:1;">Paquete IA (.md)</button>
            <button type="button" id="bk-exp-mode-notes" class="btn-secondary ${exportMode === 'notes' ? 'active' : ''}" style="flex:1;">Anotaciones (${allAnns.length})</button>
            <button type="button" id="bk-exp-mode-txt" class="btn-secondary ${exportMode === 'txt' ? 'active' : ''}" style="flex:1;">Libro completo (.txt)</button>
          </div>
          <textarea id="bk-exp-ta" readonly rows="13" class="field-inp" style="font-family:monospace;font-size:12px;">${escHtml(exportTextValue)}</textarea>
          <div class="modal-actions">
            <button type="button" id="bk-exp-copy" class="btn-primary">Copiar</button>
            <button type="button" id="bk-exp-dl" class="btn-secondary">Descargar</button>
          </div>
        </div>
      </div>
    ` : '';

    const rangeBarHtml = showRangeBar ? `
      <div id="bk-range-bar" class="book-range-bar">
        <span style="font-size:12px;font-weight:700;">Verificación por rango de páginas:</span>
        <label class="book-range-lbl">Desde <input id="bk-range-from" type="number" min="0" max="${totalPages}" value="1" class="book-range-inp" /></label>
        <label class="book-range-lbl">Hasta <input id="bk-range-to" type="number" min="1" max="${totalPages}" value="${Math.max(2, page.pageNum)}" class="book-range-inp" /></label>
        <button type="button" id="bk-range-lock" class="book-btn verified">${CHECK_SVG}<span>Bloquear rango</span></button>
        <button type="button" id="bk-range-unlock" class="book-btn">Hacer editables</button>
        <button type="button" id="bk-range-close" class="book-mini-btn">Cerrar</button>
      </div>
    ` : '';

    const flipClass = flipDir === 'next' ? 'turn-next' : (flipDir === 'prev' ? 'turn-prev' : '');
    flipDir = '';

    container.innerHTML = `
      <header class="book-topbar">
        <div class="book-top-left">
          <button type="button" id="bk-back" class="book-btn dark">Volver</button>
          <button type="button" id="bk-toc-btn" class="book-btn ${showToc ? 'active' : ''}">Índice</button>
          <span class="book-top-title">${escHtml((bookState.meta && bookState.meta.title) || 'Libro')}</span>
        </div>
        <div class="book-top-right">
          <label class="book-btn" style="cursor:pointer;">
            Subir TXT
            <input id="bk-upload-txt" type="file" accept=".txt" class="hidden" />
          </label>
          ${page.kind === 'chapter' ? `
            <button type="button" id="bk-verify-page" class="book-btn ${pageVerified ? 'verified' : ''}" title="${pageVerified ? 'Pagina bloqueada (no tocar con IA). Pulsa para desbloquear' : 'Marcar pagina como verificada y no modificable'}">
              ${CHECK_SVG}<span>${pageVerified ? 'Verificada' : 'Verificar'}</span>
            </button>
          ` : ''}
          <button type="button" id="bk-verify-range-btn" class="book-btn ${showRangeBar ? 'active' : ''}">Rango check</button>
          ${page.kind === 'chapter' ? `<button type="button" id="bk-edit-page" class="book-btn ${isEditingPage ? 'active' : ''}" ${pageVerified ? 'disabled title="Quita el check para editar esta pagina"' : ''}>${isEditingPage ? 'Leyendo' : 'Editar página'}</button>` : ''}
          <button type="button" id="bk-notes-btn" class="book-btn ${showNotes ? 'active' : ''}">Notas (${allAnns.length})</button>
          <button type="button" id="bk-export-btn" class="book-btn">Exportar</button>
          <button type="button" id="bk-cloud-save" class="book-btn accent">Guardar</button>
        </div>
      </header>
      ${rangeBarHtml}

      <div class="book-body">
        ${tocHtml}
        <main class="book-desk">
          <div class="book-sheet-wrap">
            <article class="book-sheet ${pageVerified ? 'verified' : ''} ${flipClass}">
              ${sheetBodyHtml}
            </article>
          </div>
          <div class="book-pager">
            <button type="button" id="bk-prev" class="book-btn" ${currentPageIdx <= 0 ? 'disabled' : ''}>Anterior</button>
            <span class="book-page-counter">Página ${currentPageIdx + 1} / ${totalPages}</span>
            <button type="button" id="bk-next" class="book-btn" ${currentPageIdx >= totalPages - 1 ? 'disabled' : ''}>Siguiente</button>
          </div>
        </main>
        ${notesHtml}
      </div>
      ${exportModalHtml}
    `;

    bindEvents();
    if (pendingSelection) updateSelectionBar();
  }

  function bindEvents() {
    document.getElementById('bk-back')?.addEventListener('click', close);
    document.getElementById('bk-toc-btn')?.addEventListener('click', () => {
      showToc = !showToc;
      render();
    });
    document.getElementById('bk-toc-close')?.addEventListener('click', () => {
      showToc = false;
      render();
    });
    document.getElementById('bk-notes-btn')?.addEventListener('click', () => {
      showNotes = !showNotes;
      render();
    });
    document.getElementById('bk-notes-close')?.addEventListener('click', () => {
      showNotes = false;
      render();
    });
    document.getElementById('bk-start-read')?.addEventListener('click', () => goToPage(1, 'next'));
    document.getElementById('bk-prev')?.addEventListener('click', () => goToPage(currentPageIdx - 1, 'prev'));
    document.getElementById('bk-next')?.addEventListener('click', () => goToPage(currentPageIdx + 1, 'next'));
    document.getElementById('bk-cloud-save')?.addEventListener('click', handleCloudSaveBook);
    document.getElementById('bk-add-chap-note')?.addEventListener('click', addChapterNote);
    document.getElementById('bk-add-sel-ann')?.addEventListener('click', addAnnotationFromSelection);

    document.getElementById('bk-verify-page')?.addEventListener('click', () => {
      const pg = pagesCache[currentPageIdx];
      if (!pg || pg.kind !== 'chapter') return;
      const nextVal = !isPageLocked(pg);
      setPageRangeLocked(bookState, pagesCache, pg.pageNum, pg.pageNum, nextVal);
      if (nextVal) isEditingPage = false;
      saveBookLocal();
      render();
    });
    document.getElementById('bk-verify-range-btn')?.addEventListener('click', () => {
      showRangeBar = !showRangeBar;
      render();
    });
    document.getElementById('bk-range-close')?.addEventListener('click', () => {
      showRangeBar = false;
      render();
    });
    document.getElementById('bk-range-lock')?.addEventListener('click', () => {
      const fromVal = Number(document.getElementById('bk-range-from')?.value || 1);
      const toVal = Number(document.getElementById('bk-range-to')?.value || 1);
      setPageRangeLocked(bookState, pagesCache, fromVal, toVal, true);
      isEditingPage = false;
      showRangeBar = false;
      saveBookLocal();
      render();
    });
    document.getElementById('bk-range-unlock')?.addEventListener('click', () => {
      const fromVal = Number(document.getElementById('bk-range-from')?.value || 1);
      const toVal = Number(document.getElementById('bk-range-to')?.value || 1);
      setPageRangeLocked(bookState, pagesCache, fromVal, toVal, false);
      showRangeBar = false;
      saveBookLocal();
      render();
    });

    document.getElementById('bk-edit-page')?.addEventListener('click', () => {
      const pg = pagesCache[currentPageIdx];
      if (isPageLocked(pg)) return;
      isEditingPage = !isEditingPage;
      pendingSelection = null;
      render();
    });
    document.getElementById('bk-edit-cancel')?.addEventListener('click', () => {
      isEditingPage = false;
      render();
    });
    document.getElementById('bk-edit-apply')?.addEventListener('click', () => {
      const ta = document.getElementById('bk-page-editor-ta');
      if (ta) applyEditedPage(ta.value);
    });

    document.getElementById('bk-upload-txt')?.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const parsed = parseBookTxt(String(r.result || ''));
        if (!parsed.chapters.length) return;
        bookState = parsed;
        currentPageIdx = 0;
        isEditingPage = false;
        activeAnnId = null;
        pendingSelection = null;
        saveBookLocal();
        repaginate();
        render();
      };
      r.readAsText(f);
      e.target.value = '';
    });

    container.querySelectorAll('[data-bk-goto]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-bk-goto'));
        if (window.innerWidth < 1040) showToc = false;
        goToPage(idx);
      });
    });

    container.querySelectorAll('[data-bk-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        notesFilter = btn.getAttribute('data-bk-filter');
        render();
      });
    });

    container.querySelectorAll('mark[data-ann-id]').forEach(mk => {
      mk.addEventListener('click', e => {
        e.stopPropagation();
        const id = mk.getAttribute('data-ann-id');
        activeAnnId = id;
        showNotes = true;
        render();
        requestAnimationFrame(() => {
          const cardEl = container.querySelector(`[data-note-card="${id}"]`);
          if (cardEl) cardEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
      });
    });

    container.querySelectorAll('[data-bk-jump-ann]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-bk-jump-ann');
        const ann = (bookState.annotations || []).find(x => x.id === id);
        if (!ann) return;
        activeAnnId = id;
        const target = getAnnotationPageIdx(ann);
        if (target !== currentPageIdx) goToPage(target);
        else render();
      });
    });

    container.querySelectorAll('[data-bk-del-ann]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-bk-del-ann');
        bookState.annotations = (bookState.annotations || []).filter(x => x.id !== id);
        if (activeAnnId === id) activeAnnId = null;
        saveBookLocal();
        render();
      });
    });

    container.querySelectorAll('textarea[data-ann-note]').forEach(ta => {
      ta.addEventListener('input', e => {
        const id = e.target.getAttribute('data-ann-note');
        const ann = (bookState.annotations || []).find(x => x.id === id);
        if (ann) {
          ann.note = e.target.value;
          saveBookLocal();
        }
      });
    });

    // Export modal controls
    document.getElementById('bk-export-btn')?.addEventListener('click', () => {
      exportMode = 'ai';
      render();
    });
    document.getElementById('bk-exp-close')?.addEventListener('click', () => {
      exportMode = null;
      render();
    });
    document.getElementById('bk-exp-mode-ai')?.addEventListener('click', () => {
      exportMode = 'ai';
      render();
    });
    document.getElementById('bk-exp-mode-notes')?.addEventListener('click', () => {
      exportMode = 'notes';
      render();
    });
    document.getElementById('bk-exp-mode-txt')?.addEventListener('click', () => {
      exportMode = 'txt';
      render();
    });
    document.getElementById('bk-exp-copy')?.addEventListener('click', async () => {
      const ta = document.getElementById('bk-exp-ta');
      if (!ta) return;
      try { await navigator.clipboard.writeText(ta.value); } catch (e) { ta.select(); }
      const btn = document.getElementById('bk-exp-copy');
      if (btn) { btn.textContent = 'Copiado'; setTimeout(() => { btn.textContent = 'Copiar'; }, 1400); }
    });
    document.getElementById('bk-exp-dl')?.addEventListener('click', () => {
      const ta = document.getElementById('bk-exp-ta');
      if (!ta) return;
      const fname = exportMode === 'ai'
        ? 'revision_novela_ia.md'
        : (exportMode === 'notes' ? 'anotaciones_novela.md' : 'novela_actualizada.txt');
      const blob = new Blob([ta.value], { type: 'text/plain;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(u);
    });

    // Selection + swipe inside reading sheet
    const pageBody = container.querySelector('.book-page-body');
    if (pageBody) {
      pageBody.addEventListener('mouseup', () => setTimeout(updateSelectionBar, 30));
      pageBody.addEventListener('touchend', () => setTimeout(updateSelectionBar, 160));
    }

    const sheet = container.querySelector('.book-sheet');
    if (sheet && !isEditingPage) {
      sheet.addEventListener('touchstart', e => {
        if (e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      }, { passive: true });
      sheet.addEventListener('touchend', e => {
        if (touchStartX === null || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        touchStartX = null;
        touchStartY = null;
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) return;
        if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx < 0) goToPage(currentPageIdx + 1, 'next');
          else goToPage(currentPageIdx - 1, 'prev');
        }
      }, { passive: true });
    }
  }

  document.addEventListener('selectionchange', () => {
    if (!isOpen || isEditingPage) return;
    clearTimeout(selTimer);
    selTimer = setTimeout(updateSelectionBar, 120);
  });

  document.addEventListener('keydown', e => {
    if (!isOpen || isEditingPage || exportMode) return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowRight') goToPage(currentPageIdx + 1, 'next');
    else if (e.key === 'ArrowLeft') goToPage(currentPageIdx - 1, 'prev');
    else if (e.key === 'Escape') close();
  });

  async function open() {
    isOpen = true;
    container.classList.remove('hidden');
    container.innerHTML = '<div style="padding:24px;color:#fff;">Cargando libro...</div>';
    await ensureBookLoaded();
    render();
  }

  function close() {
    isOpen = false;
    pendingSelection = null;
    isEditingPage = false;
    exportMode = null;
    container.classList.add('hidden');
  }

  return { open, close };
}
