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
  buildAiRevisionPackage,
  findSpellingIssues,
  applySpellingIssueFix
} from './bookModel.js';
import {
  normalizeBookState,
  readLocalBook,
  writeLocalBook,
  readBookIDB
} from './storage.js';
import { fetchRepoBook, pushRepoBook } from './githubSync.js';

function svgThornPath(baseX, y0, tipX, tipY, baseW, sign) {
  const pInX = baseX - sign * (0.42 * baseW);
  const pOutX = baseX + sign * (0.72 * baseW);
  const dy = tipY - y0;
  return (
    `<path d="M${pInX.toFixed(1)} ${y0.toFixed(1)} ` +
    `C${(baseX - sign * 0.05 * baseW).toFixed(1)} ${(y0 + dy * 0.25).toFixed(1)} ` +
    `${(tipX - sign * 0.28 * baseW).toFixed(1)} ${(y0 + dy * 0.65).toFixed(1)} ` +
    `${tipX.toFixed(1)} ${tipY.toFixed(1)} ` +
    `C${(baseX + sign * 0.20 * baseW).toFixed(1)} ${(y0 + dy * 0.48).toFixed(1)} ` +
    `${(baseX + sign * 0.35 * baseW).toFixed(1)} ${(y0 + dy * 0.14).toFixed(1)} ` +
    `${pOutX.toFixed(1)} ${y0.toFixed(1)} Z" fill="#181818"/>`
  );
}

function svgRoseLeafPath(baseX, y0, tipX, tipY, widthRatio, sign) {
  const dx = tipX - baseX;
  const dy = tipY - y0;
  const L = Math.hypot(dx, dy);
  if (L < 0.1) return '';
  const ux = dx / L;
  const uy = dy / L;
  const nx = -uy;
  const ny = ux;
  const pet = 0.24 * L;
  const bx = baseX + ux * pet;
  const by = y0 + uy * pet;
  const sw = 0.045 * L;
  const bL = L - pet;
  const W = widthRatio * bL;

  const stem =
    `<path d="M${(baseX - sign * 0.14 * L).toFixed(1)} ${y0.toFixed(1)} ` +
    `L${(bx - nx * sw).toFixed(1)} ${(by - ny * sw).toFixed(1)} ` +
    `L${(bx + nx * sw).toFixed(1)} ${(by + ny * sw).toFixed(1)} ` +
    `L${(baseX + sign * 0.16 * L).toFixed(1)} ${y0.toFixed(1)} Z" fill="#181818"/>`;

  const leaf =
    `<path d="M${bx.toFixed(1)} ${by.toFixed(1)} ` +
    `C${(bx + ux * 0.28 * bL + nx * 0.68 * W).toFixed(1)} ${(by + uy * 0.28 * bL + ny * 0.68 * W).toFixed(1)} ` +
    `${(bx + ux * 0.70 * bL + nx * 0.34 * W).toFixed(1)} ${(by + uy * 0.70 * bL + ny * 0.34 * W).toFixed(1)} ` +
    `${tipX.toFixed(1)} ${tipY.toFixed(1)} ` +
    `C${(bx + ux * 0.70 * bL - nx * 0.34 * W).toFixed(1)} ${(by + uy * 0.70 * bL - ny * 0.34 * W).toFixed(1)} ` +
    `${(bx + ux * 0.28 * bL - nx * 0.68 * W).toFixed(1)} ${(by + uy * 0.28 * bL - ny * 0.68 * W).toFixed(1)} ` +
    `${bx.toFixed(1)} ${by.toFixed(1)} Z" fill="#181818"/>`;

  return stem + leaf;
}

function buildOrnamentSvg() {
  const H = 32;
  const cx = 190;
  const y0 = 19;
  const side = sign => {
    const xStart = cx + sign * 0.39 * H;
    const xTaper = cx + sign * 4.92 * H;
    const xTip = cx + sign * 5.55 * H;
    const ht = 0.042 * H;

    const stem =
      `<path d="M${xStart.toFixed(1)} ${(y0 - ht).toFixed(1)} ` +
      `L${xTaper.toFixed(1)} ${(y0 - ht * 0.85).toFixed(1)} ` +
      `L${xTip.toFixed(1)} ${y0.toFixed(1)} ` +
      `L${xTaper.toFixed(1)} ${(y0 + ht * 0.85).toFixed(1)} ` +
      `L${xStart.toFixed(1)} ${(y0 + ht).toFixed(1)} Z" fill="#181818"/>`;

    const leaves = [
      [0.50, 0.91, -0.52, 0.36],
      [0.92, 1.32, -0.27, 0.34],
      [0.64, 1.07, 0.48, 0.36],
      [1.75, 2.12, 0.28, 0.34],
      [3.42, 3.88, 0.45, 0.36],
      [3.78, 4.14, -0.27, 0.34]
    ].map(([b, tx, ty, wr]) => svgRoseLeafPath(cx + sign * b * H, y0, cx + sign * tx * H, y0 + ty * H, wr, sign)).join('');

    const thorns = [
      [1.56, 1.78, -0.29, 0.24],
      [2.38, 2.57, 0.30, 0.24],
      [2.86, 3.02, -0.34, 0.23],
      [3.30, 3.41, 0.22, 0.16],
      [4.45, 4.60, 0.23, 0.19],
      [4.74, 4.88, -0.22, 0.18],
      [5.02, 5.18, 0.24, 0.19]
    ].map(([b, tx, ty, bw]) => svgThornPath(cx + sign * b * H, y0, cx + sign * tx * H, y0 + ty * H, bw * H, sign)).join('');

    return stem + leaves + thorns;
  };
  const rc = (0.315 * H).toFixed(1);
  const rd = 0.185 * H;
  const diaPts = `${cx},${(y0 - rd).toFixed(1)} ${(cx + rd).toFixed(1)},${y0} ${cx},${(y0 + rd).toFixed(1)} ${(cx - rd).toFixed(1)},${y0}`;
  return `<svg class="book-ornament-svg" viewBox="0 0 380 38" aria-hidden="true">${side(-1)}${side(1)}<circle cx="${cx}" cy="${y0}" r="${rc}" fill="#181818"/><polygon points="${diaPts}" fill="#faf6ed"/></svg>`;
}

function buildPovSprigSvg(kind, sign) {
  const y0 = 11;
  const xIn = sign === 1 ? 2 : 52;
  if (kind === 'williams') {
    const L = 48;
    const ht = 1.25;
    const xTap = xIn + sign * L * 0.72;
    const xTip = xIn + sign * L;
    const stem =
      `<path d="M${xIn} ${(y0 - ht).toFixed(1)} L${xTap.toFixed(1)} ${(y0 - ht * 0.78).toFixed(1)} ` +
      `L${xTip.toFixed(1)} ${y0} L${xTap.toFixed(1)} ${(y0 + ht * 0.78).toFixed(1)} L${xIn} ${(y0 + ht).toFixed(1)} Z" fill="#181818"/>`;
    const thorns = [
      [0.20, 0.35, 6.2, 5.4],
      [0.46, 0.64, -7.2, 6.2],
      [0.68, 0.83, 5.8, 5.1]
    ].map(([fb, ft, ty, bw]) => svgThornPath(xIn + sign * fb * L, y0, xIn + sign * ft * L, y0 + ty, bw, sign)).join('');
    return `<svg class="book-pov-sprig" viewBox="0 0 54 22" aria-hidden="true">${stem}${thorns}</svg>`;
  }
  const L = 40;
  const ht = 1.1;
  const xEnd = xIn + sign * L * 0.76;
  const stem =
    `<path d="M${xIn} ${(y0 - ht).toFixed(1)} L${xEnd.toFixed(1)} ${(y0 - ht * 0.65).toFixed(1)} ` +
    `L${xEnd.toFixed(1)} ${(y0 + ht * 0.65).toFixed(1)} L${xIn} ${(y0 + ht).toFixed(1)} Z" fill="#181818"/>`;
  const l1 = svgRoseLeafPath(xIn + sign * 0.16 * L, y0, xIn + sign * 0.58 * L, y0 - 8.4, 0.39, sign);
  const l2 = svgRoseLeafPath(xIn + sign * 0.32 * L, y0, xIn + sign * 0.76 * L, y0 + 8.0, 0.39, sign);
  const l3 = svgRoseLeafPath(xEnd - sign * 0.06 * L, y0, xIn + sign * 1.22 * L, y0 - 0.3, 0.36, sign);
  return `<svg class="book-pov-sprig" viewBox="0 0 54 22" aria-hidden="true">${stem}${l1}${l2}${l3}</svg>`;
}

const POV_SPRIG_W_L = buildPovSprigSvg('williams', -1);
const POV_SPRIG_W_R = buildPovSprigSvg('williams', 1);
const POV_SPRIG_E_L = buildPovSprigSvg('evelyn', -1);
const POV_SPRIG_E_R = buildPovSprigSvg('evelyn', 1);

function buildPovBlockHtml(rawName) {
  const name = String(rawName || '').trim();
  const low = name.toLowerCase();
  if (low.includes('william')) {
    return `<div class="book-pov-div">${POV_SPRIG_W_L}<span>${escHtml(name)}</span>${POV_SPRIG_W_R}</div>`;
  }
  if (low.includes('evelyn')) {
    return `<div class="book-pov-div">${POV_SPRIG_E_L}<span>${escHtml(name)}</span>${POV_SPRIG_E_R}</div>`;
  }
  return `<div class="book-pov-div">— ${escHtml(name)} —</div>`;
}

const ORNAMENT_SVG = buildOrnamentSvg();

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
  let isSpreadMode = window.innerWidth >= 860;
  let flipAnim = null; // { dir: 'next'|'prev', frontHtml: '', backHtml: '' }
  let showToc = false;
  let showNotes = false;
  let showSpell = false;
  let showRangeBar = false;
  let notesFilter = 'spread'; // 'spread' | 'chapter' | 'all'
  let editingPageIdx = null;
  let editingInline = null; // { pageIdx, blockId, chapterId }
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
    const chars = isSpreadMode ? 900 : (window.innerWidth < 640 ? 850 : 1080);
    const res = paginateBook(bookState, chars);
    pagesCache = res.pages;
    chapterStartMap = res.chapterStartPage;
    if (currentPageIdx >= pagesCache.length) {
      currentPageIdx = Math.max(0, pagesCache.length - 1);
    }
  }

  function getVisiblePageIndices() {
    if (!pagesCache.length) return [];
    if (currentPageIdx === 0 || !isSpreadMode) return [currentPageIdx];
    const leftIdx = (currentPageIdx % 2 === 1) ? currentPageIdx : currentPageIdx - 1;
    const rightIdx = leftIdx + 1;
    return rightIdx < pagesCache.length ? [leftIdx, rightIdx] : [leftIdx];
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
        meta: { title: 'Sin mirar al frente', subtitle: 'Sube un archivo TXT para comenzar', author: '' },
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

  function buildPageInnerHtml(pageIdx, totalPages, allAnns, forStaticSnapshot = false) {
    if (pageIdx === null || pageIdx === undefined || pageIdx >= pagesCache.length) {
      return `
        <div class="book-page-head"><span>Fin del manuscrito</span><span></span></div>
        <div class="book-page-body"><div class="book-endpaper">Fin de las páginas disponibles.</div></div>
        <div class="book-page-foot"></div>
      `;
    }

    const page = pagesCache[pageIdx];

    if (page.kind === 'prelim') {
      const m = page.meta || (bookState && bookState.meta) || {};
      const titleText = m.title || 'Sin mirar al frente';
      const authorText = m.author || 'Pau';
      const dedText = m.dedication || 'Para quien aprendió a sostener la mirada sin apartarla.';
      const quoteText = m.quote || '«A veces pasamos meses mirando a todas partes para no admitir lo único que tenemos delante.»';
      return `
        <div class="book-page-head"><span class="book-head-chap">${escHtml(titleText)}</span><span></span></div>
        <div class="book-page-body book-prelim-body">
          <div class="book-prelim-top">
            ${dedText ? `<p class="book-prelim-ded">${escHtml(dedText)}</p>` : ''}
            ${quoteText ? `<blockquote class="book-prelim-quote">${escHtml(quoteText)}</blockquote>` : ''}
          </div>
          <div class="book-prelim-credits">
            <strong>${escHtml(titleText)}</strong>
            <div>&copy; 2026 ${escHtml(authorText)}</div>
            <div>Primera edición editorial · Manuscrito de lectura y revisión</div>
            <p>Esta es una obra de ficción contemporánea. Cualquier parecido con personas o episodios reales responde únicamente al pulso narrativo de la historia.</p>
            <div>Maquetación editorial · 155 × 235 mm</div>
          </div>
        </div>
        <div class="book-page-foot">Preliminares</div>
      `;
    }

    if (page.kind === 'toc') {
      const entries = page.entries || [];
      return `
        <div class="book-page-head"><span class="book-head-chap">Índice</span><span></span></div>
        <div class="book-page-body book-inner-toc-body">
          <h2 class="book-inner-toc-title">ÍNDICE</h2>
          <div class="book-scene-div book-toc-divider">${ORNAMENT_SVG}</div>
          <div class="book-inner-toc-list">
            ${entries.map(ent => `
              <button type="button" data-bk-goto="${ent.startIdx}" class="book-inner-toc-row">
                <span class="book-inner-toc-name"><strong>${escHtml(ent.num)}</strong>${ent.title ? ' · ' + escHtml(ent.title) : ''}</span>
                <span class="book-inner-toc-pg">${ent.pageNum}</span>
              </button>
            `).join('')}
          </div>
        </div>
        <div class="book-page-foot">Página ${page.pageNum} de ${totalPages}</div>
      `;
    }

    const pageVerified = isPageLocked(page);
    const isPageEdit = !forStaticSnapshot && editingPageIdx === pageIdx;

    if (isPageEdit) {
      return `
        <div class="book-page-head">
          <span>${escHtml(page.chapterLabel)} (Editando)</span>
          <button type="button" data-bk-edit-cancel class="book-mini-btn">Cerrar</button>
        </div>
        <div class="book-edit-wrap">
          <p class="book-edit-hint">Edita manualmente el texto. El navegador subrayará las faltas ortográficas en español.</p>
          <textarea id="bk-page-editor-ta" spellcheck="true" lang="es" class="book-edit-ta">${escHtml(getPageTextForEdit(page))}</textarea>
          <div class="book-edit-actions">
            <button type="button" data-bk-edit-cancel class="book-btn">Cancelar</button>
            <button type="button" id="bk-edit-apply" class="book-btn primary">Aplicar cambios</button>
          </div>
        </div>
        <div class="book-page-foot">Página ${page.pageNum} de ${totalPages}</div>
      `;
    }

    const pageAnns = allAnns.filter(a => a.chapterId === page.chapterId && a.blockId && a.quote);
    const blocksHtml = (page.blocks || []).map(b => {
      if (b.type === 'pov') {
        return buildPovBlockHtml(b.name || '');
      }
      if (b.type === 'scene') {
        return `<div class="book-scene-div">${ORNAMENT_SVG}</div>`;
      }

      if (!forStaticSnapshot && editingInline && editingInline.pageIdx === pageIdx && editingInline.blockId === b.id) {
        return `
          <div class="book-inline-box">
            <textarea id="bk-inline-ta" spellcheck="true" lang="es" rows="4" class="book-inline-ta">${escHtml(b.text || '')}</textarea>
            <div class="book-inline-actions">
              <button type="button" id="bk-inline-cancel" class="book-mini-btn">Cancelar</button>
              <button type="button" id="bk-inline-save" class="book-mini-btn accent">Guardar párrafo</button>
            </div>
          </div>
        `;
      }

      const bAnns = pageAnns.filter(a => a.blockId === b.id);
      const editableAttr = pageVerified ? '' : `data-editable-para="${escHtml(b.id)}" data-para-page="${pageIdx}" title="Doble clic para editar este parrafo manualmente"`;
      return `<p class="book-para ${pageVerified ? '' : 'can-inline'}" data-block-id="${escHtml(b.id)}" ${editableAttr}>${renderParagraphWithHighlights(b.text || '', bAnns)}</p>`;
    }).join('');

    const headControls = forStaticSnapshot ? '' : `
      <div class="book-page-head-acts">
        <button type="button" data-bk-verify-idx="${pageIdx}" class="book-head-pill ${pageVerified ? 'verified' : ''}" title="${pageVerified ? 'Pagina bloqueada (no tocar con IA). Pulsa para desbloquear' : 'Verificar pagina como final'}">
          ${CHECK_SVG}<span>${pageVerified ? 'Verificada' : 'Verificar'}</span>
        </button>
        <button type="button" data-bk-edit-idx="${pageIdx}" class="book-head-pill" ${pageVerified ? 'disabled title="Quita el check para editar"' : 'title="Editar pagina manualmente"'}>Editar</button>
      </div>
    `;

    return `
      <div class="book-page-head">
        <span class="book-head-chap">${escHtml(page.chapterLabel)}${page.activePov ? ' · ' + escHtml(page.activePov) : ''}</span>
        ${headControls}
      </div>
      ${page.startBlockIdx === 0 ? `
        <div class="book-chap-banner">
          <div class="book-chap-num">${escHtml(page.chapterNum)}</div>
          ${page.chapterTitle ? `<h2 class="book-chap-title">${escHtml(page.chapterTitle)}</h2>` : ''}
        </div>
      ` : ''}
      <div class="book-page-body" data-body-page="${pageIdx}">${blocksHtml || '<p class="book-para" style="color:#78716c;">Página vacía.</p>'}</div>
      <div class="book-page-foot">Página ${page.pageNum} de ${totalPages}</div>
    `;
  }

  function goToPage(targetIdx, dir = '') {
    if (!pagesCache.length) return;
    let clamped = Math.max(0, Math.min(pagesCache.length - 1, targetIdx));
    if (isSpreadMode && clamped > 0 && clamped % 2 === 0) {
      clamped = clamped - 1;
    }
    if (clamped === currentPageIdx && !dir) return;

    const totalPages = pagesCache.length;
    const allAnns = (bookState && bookState.annotations) || [];
    const oldIndices = getVisiblePageIndices();
    const resolvedDir = dir || (clamped > currentPageIdx ? 'next' : 'prev');

    let frontHtml = '';
    let backHtml = '';
    if (isSpreadMode && currentPageIdx > 0 && clamped > 0) {
      const oldRightIdx = oldIndices[1] ?? oldIndices[0];
      const oldLeftIdx = oldIndices[0];
      const newLeftIdx = clamped;
      const newRightIdx = clamped + 1;
      if (resolvedDir === 'next') {
        frontHtml = buildPageInnerHtml(oldRightIdx, totalPages, allAnns, true);
        backHtml = buildPageInnerHtml(newLeftIdx, totalPages, allAnns, true);
      } else {
        frontHtml = buildPageInnerHtml(oldLeftIdx, totalPages, allAnns, true);
        backHtml = buildPageInnerHtml(newRightIdx < totalPages ? newRightIdx : null, totalPages, allAnns, true);
      }
    }

    flipAnim = { dir: resolvedDir, frontHtml, backHtml };
    currentPageIdx = clamped;
    editingPageIdx = null;
    editingInline = null;
    pendingSelection = null;
    render();
  }

  function stepPage(deltaSign) {
    if (currentPageIdx === 0 && deltaSign > 0) {
      goToPage(1, 'next');
      return;
    }
    if (!isSpreadMode) {
      goToPage(currentPageIdx + deltaSign, deltaSign > 0 ? 'next' : 'prev');
      return;
    }
    if (deltaSign < 0) {
      if (currentPageIdx <= 1) goToPage(0, 'prev');
      else goToPage(currentPageIdx - 2, 'prev');
    } else {
      const nextIdx = currentPageIdx + 2;
      if (nextIdx < pagesCache.length) goToPage(nextIdx, 'next');
    }
  }

  function getPageTextForEdit(page) {
    return (page.blocks || []).map(b => {
      if (b.type === 'pov') return `POV: ${b.name}`;
      if (b.type === 'scene') return '***';
      return b.text || '';
    }).join('\n\n');
  }

  function applyEditedPage(rawText) {
    if (editingPageIdx === null) return;
    const page = pagesCache[editingPageIdx];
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
      if (mPov) return { id: keepId, type: 'pov', name: mPov[1].trim(), locked: Boolean(prev && prev.locked) };
      if (/^(?:\*\s*\*\s*\*|---|===+|—\s*—\s*—)$/.test(chunk)) return { id: keepId, type: 'scene', locked: Boolean(prev && prev.locked) };
      return { id: keepId, type: 'para', text: chunk.replace(/\n+/g, ' '), locked: Boolean(prev && prev.locked) };
    });

    ch.blocks.splice(page.startBlockIdx, page.endBlockIdx - page.startBlockIdx, ...newSlice);
    editingPageIdx = null;
    saveBookLocal();
    repaginate();
    render();
  }

  function applyInlineParagraphEdit(newText) {
    if (!editingInline || !bookState) return;
    const ch = bookState.chapters.find(c => c.id === editingInline.chapterId);
    if (ch) {
      const blk = (ch.blocks || []).find(b => b.id === editingInline.blockId);
      if (blk && !blk.locked) {
        const clean = String(newText || '').replace(/\s*\n+\s*/g, ' ').trim();
        if (clean) blk.text = clean;
      }
    }
    editingInline = null;
    saveBookLocal();
    repaginate();
    render();
  }

  function readSelectionInBook() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const quote = sel.toString().replace(/\s+/g, ' ').trim();
    if (!quote || quote.length < 2) return null;

    const range = sel.getRangeAt(0);
    let node = range.startContainer;
    while (node && node.nodeType !== 1) node = node.parentNode;
    const paraEl = node ? node.closest('[data-block-id]') : null;
    const bodyEl = node ? node.closest('.book-page-body') : null;
    if (!paraEl || !bodyEl) return null;

    const blockId = paraEl.getAttribute('data-block-id') || '';
    const pgIdx = Number(paraEl.getAttribute('data-para-page') ?? currentPageIdx);
    const page = pagesCache[pgIdx] || pagesCache[currentPageIdx];
    if (!page || page.kind !== 'chapter') return null;

    return {
      chapterId: page.chapterId,
      chapterTitle: page.chapterLabel,
      blockId,
      quote
    };
  }

  function updateSelectionBar() {
    if (editingPageIdx !== null || editingInline || !isOpen) return;
    pendingSelection = readSelectionInBook();
    const bar = document.getElementById('bk-sel-bar');
    if (!bar) return;
    if (pendingSelection) {
      const preview = document.getElementById('bk-sel-quote');
      if (preview) {
        const q = pendingSelection.quote;
        preview.textContent = q.length > 56 ? `"${q.slice(0, 56)}..."` : `"${q}"`;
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
    showSpell = false;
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
    const visible = getVisiblePageIndices();
    const page = pagesCache[visible[0] ?? currentPageIdx];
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
    showSpell = false;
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

  function getFilteredAnnotations(visibleIndices) {
    const all = (bookState && bookState.annotations) || [];
    if (notesFilter === 'all' || !visibleIndices.length || visibleIndices[0] === 0) return all;

    const chIds = new Set();
    const blockIds = new Set();
    visibleIndices.forEach(idx => {
      const pg = pagesCache[idx];
      if (!pg || pg.kind !== 'chapter') return;
      if (pg.chapterId) chIds.add(pg.chapterId);
      (pg.blocks || []).forEach(b => { if (b.id) blockIds.add(b.id); });
    });

    if (notesFilter === 'chapter') return all.filter(a => chIds.has(a.chapterId));
    return all.filter(a => chIds.has(a.chapterId) && (!a.blockId || blockIds.has(a.blockId)));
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

    const totalPages = pagesCache.length;
    const visibleIndices = getVisiblePageIndices();
    const primaryPage = pagesCache[visibleIndices[0] ?? 0];
    const verSummary = getVerificationSummary(pagesCache);
    const allAnns = bookState.annotations || [];
    const spellIssues = findSpellingIssues(bookState, pagesCache);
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
        ${totalPages > 2 ? `
          <button type="button" data-bk-goto="1" class="book-toc-item ${visibleIndices.includes(1) || visibleIndices.includes(2) ? 'active' : ''}">
            <span>Preliminares e índice</span>
            <span class="book-toc-pg">2-3</span>
          </button>
        ` : ''}
        ${(bookState.chapters || []).map(ch => {
          const startIdx = chapterStartMap[ch.id] ?? 0;
          const cnt = chapterAnnsCount.get(ch.id) || 0;
          const isCur = visibleIndices.some(vi => pagesCache[vi] && pagesCache[vi].chapterId === ch.id);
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

    // Book Center Rendering (Cover vs 1-Page Focus vs Realistic 2-Page Spread)
    let bookStageHtml = '';
    const anim = flipAnim;
    flipAnim = null;

    if (currentPageIdx === 0) {
      const m = bookState.meta || {};
      const animClass = anim ? (anim.dir === 'prev' ? 'cover-close' : '') : '';
      bookStageHtml = `
        <div class="book-cover-wrap">
          <article class="book-hardcover ${animClass}">
            <div class="book-hardcover-frame">
              <div class="book-cover-kicker">EDICIÓN DIGITAL · FLIPBOOK</div>
              <h1 class="book-hardcover-title">${escHtml(m.title || 'Sin mirar al frente')}</h1>
              ${m.subtitle ? `<p class="book-hardcover-sub">${escHtml(m.subtitle)}</p>` : ''}
              ${m.author ? `<p class="book-hardcover-author">${escHtml(m.author)}</p>` : ''}
              <div class="book-hardcover-stats">
                <span>${(bookState.chapters || []).length} capítulos</span>
                <span>·</span>
                <span>${totalPages} páginas</span>
                <span>·</span>
                <span>${allAnns.length} anotaciones</span>
              </div>
              ${totalPages > 1 ? `<button type="button" id="bk-start-read" class="book-hardcover-btn">Abrir libro</button>` : '<p style="font-size:13px;color:#cbd5e1;">Sube un archivo .txt arriba para empezar.</p>'}
            </div>
          </article>
        </div>
      `;
    } else if (isSpreadMode) {
      const leftIdx = visibleIndices[0];
      const rightIdx = leftIdx + 1 < totalPages ? leftIdx + 1 : null;
      const leftVerified = isPageLocked(pagesCache[leftIdx]);
      const rightVerified = rightIdx !== null && isPageLocked(pagesCache[rightIdx]);

      const leafHtml = (anim && anim.frontHtml) ? `
        <div class="book-flip-leaf ${anim.dir === 'next' ? 'flip-next' : 'flip-prev'}">
          <div class="book-flip-face book-flip-front">${anim.frontHtml}</div>
          <div class="book-flip-face book-flip-back">${anim.backHtml}</div>
        </div>
      ` : '';

      bookStageHtml = `
        <div class="book-binding ${anim && anim.dir === 'next' && !anim.frontHtml ? 'cover-open' : ''}">
          <div class="book-spread">
            <article class="book-leaf book-leaf-left ${leftVerified ? 'verified' : ''}">
              ${buildPageInnerHtml(leftIdx, totalPages, allAnns, false)}
            </article>
            <div class="book-spine" aria-hidden="true"></div>
            <article class="book-leaf book-leaf-right ${rightVerified ? 'verified' : ''}">
              ${buildPageInnerHtml(rightIdx, totalPages, allAnns, false)}
            </article>
            ${leafHtml}
          </div>
        </div>
      `;
    } else {
      const pgIdx = visibleIndices[0];
      const pgVerified = isPageLocked(pagesCache[pgIdx]);
      const singleAnimClass = anim ? (anim.dir === 'next' ? 'turn-next' : 'turn-prev') : '';
      bookStageHtml = `
        <div class="book-sheet-wrap">
          <article class="book-sheet ${pgVerified ? 'verified' : ''} ${singleAnimClass}">
            ${buildPageInnerHtml(pgIdx, totalPages, allAnns, false)}
          </article>
        </div>
      `;
    }

    const visibleAnns = getFilteredAnnotations(visibleIndices);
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
          <button type="button" data-bk-filter="spread" class="book-filter-btn ${notesFilter === 'spread' ? 'active' : ''}">Vista</button>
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
                <textarea data-ann-note="${escHtml(a.id)}" spellcheck="true" lang="es" rows="3" placeholder="Escribe aqui la observacion o cambio para este punto..." class="book-note-ta">${escHtml(a.note || '')}</textarea>
              </div>
            `;
          }).join('') : '<div class="book-notes-empty">Selecciona cualquier frase del libro y pulsa "+ Anotar frase", o haz doble clic sobre un párrafo editable para cambiar palabras directamente.</div>'}
        </div>
      </aside>
    ` : '';

    const spellHtml = showSpell ? `
      <aside class="book-notes-pane">
        <div class="book-notes-head">
          <strong>Ortografía (${spellIssues.length})</strong>
          <div style="display:flex;gap:6px;">
            ${spellIssues.length ? '<button type="button" id="bk-spell-fix-all" class="book-mini-btn accent">Corregir todo</button>' : ''}
            <button type="button" id="bk-spell-close" class="book-mini-btn">Ocultar</button>
          </div>
        </div>
        <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.4;">Revisa tildes, palabras repetidas y espacios dobles en páginas editables. También tienes corrector en rojo al editar manualmente.</p>
        <div class="book-notes-list">
          ${spellIssues.length ? spellIssues.map((iss, idx) => `
            <div class="book-note-card">
              <div class="book-note-meta">
                <button type="button" data-bk-jump-page="${iss.pageNum - 1}" class="book-jump-btn">${escHtml(iss.chapterLabel)} · p.${iss.pageNum}</button>
                <span style="font-size:10px;color:#94a3b8;text-transform:uppercase;">${escHtml(iss.kind)}</span>
              </div>
              <div style="font-size:12px;color:#e2e8f0;">
                <span style="color:#fca5a5;text-decoration:line-through;">${escHtml(iss.found)}</span>
                <span> -> </span>
                <strong style="color:#86efac;">${escHtml(iss.suggestion)}</strong>
              </div>
              <div style="font-size:11px;color:#94a3b8;font-style:italic;">"...${escHtml(iss.context)}..."</div>
              <div style="display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" data-bk-fix-issue="${idx}" class="book-mini-btn accent">Corregir</button>
              </div>
            </div>
          `).join('') : '<div class="book-notes-empty">No se detectaron erratas evidentes en las páginas editables.</div>'}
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

    const lastVisiblePageNum = visibleIndices.length ? pagesCache[visibleIndices[visibleIndices.length - 1]].pageNum : 1;
    const rangeBarHtml = showRangeBar ? `
      <div id="bk-range-bar" class="book-range-bar">
        <span style="font-size:12px;font-weight:700;">Verificación por rango de páginas:</span>
        <label class="book-range-lbl">Desde <input id="bk-range-from" type="number" min="0" max="${totalPages}" value="1" class="book-range-inp" /></label>
        <label class="book-range-lbl">Hasta <input id="bk-range-to" type="number" min="1" max="${totalPages}" value="${Math.max(2, lastVisiblePageNum)}" class="book-range-inp" /></label>
        <button type="button" id="bk-range-lock" class="book-btn verified">${CHECK_SVG}<span>Bloquear rango</span></button>
        <button type="button" id="bk-range-unlock" class="book-btn">Hacer editables</button>
        <button type="button" id="bk-range-close" class="book-mini-btn">Cerrar</button>
      </div>
    ` : '';

    const pagerLabel = currentPageIdx === 0
      ? `Portada (1 / ${totalPages})`
      : (visibleIndices.length === 2
        ? `Páginas ${visibleIndices[0] + 1}-${visibleIndices[1] + 1} / ${totalPages}`
        : `Página ${visibleIndices[0] + 1} / ${totalPages}`);

    const atLastSpread = currentPageIdx === 0
      ? totalPages <= 1
      : (isSpreadMode ? (visibleIndices[visibleIndices.length - 1] >= totalPages - 1) : (currentPageIdx >= totalPages - 1));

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
          <button type="button" id="bk-spread-toggle" class="book-btn ${isSpreadMode ? 'active' : ''}" title="Alternar entre 2 paginas abiertas y 1 pagina">${isSpreadMode ? '2 págs.' : '1 pág.'}</button>
          <button type="button" id="bk-verify-range-btn" class="book-btn ${showRangeBar ? 'active' : ''}">Rango check</button>
          <button type="button" id="bk-spell-btn" class="book-btn ${showSpell ? 'active' : ''}">Ortografía (${spellIssues.length})</button>
          <button type="button" id="bk-notes-btn" class="book-btn ${showNotes ? 'active' : ''}">Notas (${allAnns.length})</button>
          <button type="button" id="bk-export-btn" class="book-btn">Exportar</button>
          <button type="button" id="bk-cloud-save" class="book-btn accent">Guardar</button>
        </div>
      </header>
      ${rangeBarHtml}

      <div class="book-body">
        ${tocHtml}
        <main class="book-desk">
          ${bookStageHtml}
          <div id="bk-sel-bar" class="book-sel-bar hidden">
            <span id="bk-sel-quote" class="book-sel-quote"></span>
            <button type="button" id="bk-add-sel-ann" class="book-btn primary">+ Anotar frase</button>
          </div>
          <div class="book-pager">
            <button type="button" id="bk-prev" class="book-btn" ${currentPageIdx <= 0 ? 'disabled' : ''}>Anterior</button>
            <span class="book-page-counter">${pagerLabel}</span>
            <button type="button" id="bk-next" class="book-btn" ${atLastSpread ? 'disabled' : ''}>Siguiente</button>
          </div>
        </main>
        ${notesHtml}
        ${spellHtml}
      </div>
      ${exportModalHtml}
    `;

    bindEvents(spellIssues);
    if (pendingSelection) updateSelectionBar();
  }

  function bindEvents(spellIssues) {
    document.getElementById('bk-back')?.addEventListener('click', close);
    document.getElementById('bk-toc-btn')?.addEventListener('click', () => {
      showToc = !showToc;
      render();
    });
    document.getElementById('bk-toc-close')?.addEventListener('click', () => {
      showToc = false;
      render();
    });
    document.getElementById('bk-spread-toggle')?.addEventListener('click', () => {
      isSpreadMode = !isSpreadMode;
      editingPageIdx = null;
      editingInline = null;
      repaginate();
      if (isSpreadMode && currentPageIdx > 0 && currentPageIdx % 2 === 0) {
        currentPageIdx = currentPageIdx - 1;
      }
      render();
    });
    document.getElementById('bk-notes-btn')?.addEventListener('click', () => {
      showNotes = !showNotes;
      if (showNotes) showSpell = false;
      render();
    });
    document.getElementById('bk-notes-close')?.addEventListener('click', () => {
      showNotes = false;
      render();
    });
    document.getElementById('bk-spell-btn')?.addEventListener('click', () => {
      showSpell = !showSpell;
      if (showSpell) showNotes = false;
      render();
    });
    document.getElementById('bk-spell-close')?.addEventListener('click', () => {
      showSpell = false;
      render();
    });
    document.getElementById('bk-spell-fix-all')?.addEventListener('click', () => {
      const allIssues = findSpellingIssues(bookState, pagesCache);
      let changed = 0;
      allIssues.forEach(iss => {
        if (applySpellingIssueFix(bookState, iss)) changed++;
      });
      if (changed > 0) {
        saveBookLocal();
        repaginate();
        render();
      }
    });
    document.getElementById('bk-start-read')?.addEventListener('click', () => goToPage(1, 'next'));
    document.getElementById('bk-prev')?.addEventListener('click', () => stepPage(-1));
    document.getElementById('bk-next')?.addEventListener('click', () => stepPage(1));
    document.getElementById('bk-cloud-save')?.addEventListener('click', handleCloudSaveBook);
    document.getElementById('bk-add-chap-note')?.addEventListener('click', addChapterNote);
    document.getElementById('bk-add-sel-ann')?.addEventListener('click', addAnnotationFromSelection);

    // Per-page verify & edit buttons (works independently for Left & Right page!)
    container.querySelectorAll('[data-bk-verify-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-bk-verify-idx'));
        const pg = pagesCache[idx];
        if (!pg || pg.kind !== 'chapter') return;
        const nextVal = !isPageLocked(pg);
        setPageRangeLocked(bookState, pagesCache, pg.pageNum, pg.pageNum, nextVal);
        if (nextVal && editingPageIdx === idx) editingPageIdx = null;
        if (nextVal && editingInline && editingInline.pageIdx === idx) editingInline = null;
        saveBookLocal();
        render();
      });
    });

    container.querySelectorAll('[data-bk-edit-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-bk-edit-idx'));
        const pg = pagesCache[idx];
        if (!pg || isPageLocked(pg)) return;
        editingPageIdx = editingPageIdx === idx ? null : idx;
        editingInline = null;
        pendingSelection = null;
        render();
        requestAnimationFrame(() => {
          document.getElementById('bk-page-editor-ta')?.focus();
        });
      });
    });

    container.querySelectorAll('[data-bk-edit-cancel]').forEach(btn => {
      btn.addEventListener('click', () => {
        editingPageIdx = null;
        render();
      });
    });
    document.getElementById('bk-edit-apply')?.addEventListener('click', () => {
      const ta = document.getElementById('bk-page-editor-ta');
      if (ta) applyEditedPage(ta.value);
    });

    // Double-click paragraph to edit manually inline
    container.querySelectorAll('[data-editable-para]').forEach(pEl => {
      pEl.addEventListener('dblclick', () => {
        const blockId = pEl.getAttribute('data-editable-para');
        const pageIdx = Number(pEl.getAttribute('data-para-page'));
        const pg = pagesCache[pageIdx];
        if (!pg || isPageLocked(pg)) return;
        editingInline = { pageIdx, blockId, chapterId: pg.chapterId };
        editingPageIdx = null;
        pendingSelection = null;
        render();
        requestAnimationFrame(() => {
          const ta = document.getElementById('bk-inline-ta');
          if (ta) {
            ta.style.height = 'auto';
            ta.style.height = Math.max(84, ta.scrollHeight + 4) + 'px';
            ta.focus();
          }
        });
      });
    });

    document.getElementById('bk-inline-cancel')?.addEventListener('click', () => {
      editingInline = null;
      render();
    });
    document.getElementById('bk-inline-save')?.addEventListener('click', () => {
      const ta = document.getElementById('bk-inline-ta');
      if (ta) applyInlineParagraphEdit(ta.value);
    });
    document.getElementById('bk-inline-ta')?.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        applyInlineParagraphEdit(e.target.value);
      } else if (e.key === 'Escape') {
        editingInline = null;
        render();
      }
    });

    // Range lock controls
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
      editingPageIdx = null;
      editingInline = null;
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

    document.getElementById('bk-upload-txt')?.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const parsed = parseBookTxt(String(r.result || ''));
        if (!parsed.chapters.length) return;
        bookState = parsed;
        currentPageIdx = 0;
        editingPageIdx = null;
        editingInline = null;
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

    container.querySelectorAll('[data-bk-jump-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-bk-jump-page'));
        goToPage(idx);
      });
    });

    container.querySelectorAll('[data-bk-fix-issue]').forEach(btn => {
      btn.addEventListener('click', () => {
        const iss = spellIssues[Number(btn.getAttribute('data-bk-fix-issue'))];
        if (iss && applySpellingIssueFix(bookState, iss)) {
          saveBookLocal();
          repaginate();
          render();
        }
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
        showSpell = false;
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
        if (!getVisiblePageIndices().includes(target)) goToPage(target);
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

    // Selection listeners across all visible page bodies
    container.querySelectorAll('.book-page-body').forEach(pb => {
      pb.addEventListener('mouseup', () => setTimeout(updateSelectionBar, 30));
      pb.addEventListener('touchend', () => setTimeout(updateSelectionBar, 160));
    });

    // Swipe navigation on touch screens
    const deskTarget = container.querySelector('.book-spread') || container.querySelector('.book-sheet');
    if (deskTarget && editingPageIdx === null && !editingInline) {
      deskTarget.addEventListener('touchstart', e => {
        if (e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      }, { passive: true });
      deskTarget.addEventListener('touchend', e => {
        if (touchStartX === null || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        touchStartX = null;
        touchStartY = null;
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) return;
        if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx < 0) stepPage(1);
          else stepPage(-1);
        }
      }, { passive: true });
    }
  }

  document.addEventListener('selectionchange', () => {
    if (!isOpen || editingPageIdx !== null || editingInline) return;
    clearTimeout(selTimer);
    selTimer = setTimeout(updateSelectionBar, 120);
  });

  document.addEventListener('keydown', e => {
    if (!isOpen || editingPageIdx !== null || editingInline || exportMode) return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowRight') stepPage(1);
    else if (e.key === 'ArrowLeft') stepPage(-1);
    else if (e.key === 'Escape') close();
  });

  async function open() {
    isOpen = true;
    isSpreadMode = window.innerWidth >= 860;
    container.classList.remove('hidden');
    container.innerHTML = '<div style="padding:24px;color:#fff;">Cargando libro...</div>';
    await ensureBookLoaded();
    render();
  }

  function close() {
    isOpen = false;
    pendingSelection = null;
    editingPageIdx = null;
    editingInline = null;
    exportMode = null;
    container.classList.add('hidden');
  }

  return { open, close };
}
