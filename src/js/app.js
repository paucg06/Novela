import { esc, formatInlineText, formatLiveEditorHtml, parseBodySections, serializeBodySections } from './formatter.js';
import {
  NOTE_COLORS,
  uid,
  normalizeCard,
  normalizePov,
  normalizeState,
  readLocalState,
  writeLocalState,
  readIDB,
  loadHistory,
  saveHistory
} from './storage.js';
import {
  getGitHubConfig,
  saveGitHubConfig,
  fetchRepoBoard,
  pushRepoBoard
} from './githubSync.js';
import { loadVaultDescriptor, decryptVaultToken } from './vault.js';
import { createBookReader } from './bookReader.js';

const AUTH_STORAGE_KEY = 'novela_pv_unlocked_v1';
let cachedVault = null;

const FALLBACK_PRESET = {
  updatedAt: '2026-12-02T01:33:34.000Z',
  activeBoardId: 'board_4eso',
  boards: [
    {
      id: 'board_4eso',
      name: '4.º ESO',
      subtitle: 'Curso 2021-2022',
      accent: '#7dd3fc',
      columns: [
        { id: 'c_4_p1a', title: '1.ª PARTE · CLASES', subtitle: 'Primera parte del curso' },
        { id: 'c_4_p1b', title: 'VIAJE FIN DE CURSO', subtitle: 'Grupo Viva los Culos' },
        { id: 'c_4_p2', title: '2.ª PARTE · POST-PASCUA', subtitle: '26 abr - 17 jun 2022' },
        { id: 'c_4_ver', title: 'VERANO 2022', subtitle: '18 jun - 11 sep 2022' }
      ],
      cards: []
    },
    {
      id: 'board_1bach',
      name: '1.º Bach',
      subtitle: 'Sep 2022 - 13 Feb 2023',
      accent: '#fde047',
      columns: [
        { id: 'c_1_p1a', title: '1.ª PARTE · SEP - DIC', subtitle: '12 sep - 22 dic 2022' },
        { id: 'c_1_nav', title: 'NAVIDAD 2022', subtitle: '23 dic - 6 ene 2023' },
        { id: 'c_1_pre', title: 'ENE - 13 FEB 2023', subtitle: '9 ene - 13 feb' }
      ],
      cards: []
    },
    {
      id: 'board_novios',
      name: 'Saliendo -> Final',
      subtitle: '14 Feb 2023 - 14 Feb 2024',
      accent: '#f0abfc',
      columns: [
        { id: 'c_n_p1', title: '14 FEB - PASCUA 23', subtitle: '14 feb - 5 abr 2023' },
        { id: 'c_n_pas', title: 'PASCUA 2023', subtitle: '6 - 17 abr 2023' },
        { id: 'c_n_ver', title: 'VERANO 2023', subtitle: '22 jun - 10 sep 2023' },
        { id: 'c_n_2b1', title: '2.º BACH · SEP - DIC', subtitle: '11 sep - 22 dic 2023' },
        { id: 'c_n_nav', title: 'NAVIDAD 2023', subtitle: '23 dic - 7 ene 2024' },
        { id: 'c_n_end', title: 'ENE - 14 FEB 2024', subtitle: '8 ene - 14 feb 2024' }
      ],
      cards: []
    }
  ]
};

// Crisp Inline SVG Icons (Zero Emojis)
const SVG = {
  grip: '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><circle cx="5" cy="3" r="1.4"/><circle cx="11" cy="3" r="1.4"/><circle cx="5" cy="8" r="1.4"/><circle cx="11" cy="8" r="1.4"/><circle cx="5" cy="13" r="1.4"/><circle cx="11" cy="13" r="1.4"/></svg>',
  pencil: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  minus: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  expand: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>',
  close: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>',
  chevDown: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
  chevRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  povW: '<svg class="pov-token" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="#dc2626" stroke="#7f1d1d" stroke-width="2"/><line x1="8" y1="8" x2="16" y2="16" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round"/><line x1="16" y1="8" x2="8" y2="16" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round"/></svg>',
  povE: '<svg class="pov-token" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="#60a5fa" stroke="#1e3a8a" stroke-width="2.4"/><circle cx="12" cy="12" r="5" fill="none" stroke="#ffffff" stroke-width="2.6"/></svg>',
  doneEmpty: '<svg class="done-token" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.2" y="2.2" width="19.6" height="19.6" rx="4.5" fill="rgba(255,255,255,0.45)" stroke="#334155" stroke-width="2.2"/></svg>',
  doneChecked: '<svg class="done-token" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.2" y="2.2" width="19.6" height="19.6" rx="4.5" fill="#64748b" stroke="#334155" stroke-width="2.2"/><polyline points="7 12.5 10.6 16 17.2 8.5" fill="none" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

let state = normalizeState(FALLBACK_PRESET);
let searchQuery = '';
let openColorMenuId = null;
let editingSection = null; // { cardId, secKey }
let fullEditorCardId = null;
let fullEditorMode = 'edit';
let fullShowColors = false;
let editorUndoStack = [];
let editorRedoStack = [];
let editorLastUndoAt = 0;
let modalColor = 'yellow';
let modalPov = [];
let historyStack = loadHistory();
let redoStack = [];
let focusBeforeSnap = null;
let confirmActionCallback = null;
let dragSession = null;

function timeNowStr() {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
}

function updateSavePill(text) {
  const pill = document.getElementById('save-pill');
  if (pill) pill.textContent = text;
}

function saveLocal(isPeriodic = false) {
  state.updatedAt = new Date().toISOString();
  writeLocalState(state);
  updateSavePill(`${isPeriodic ? 'Auto' : 'Local'} ${timeNowStr()}`);
}

function updateHistoryButtons() {
  const u = document.getElementById('btn-undo');
  const r = document.getElementById('btn-redo');
  if (u) u.disabled = historyStack.length === 0;
  if (r) r.disabled = redoStack.length === 0;
}

function pushHistory(label, customSnap = null) {
  const snap = customSnap || JSON.stringify(state);
  if (historyStack.length && historyStack[historyStack.length - 1].snapshot === snap) return;
  historyStack.push({ label, time: timeNowStr(), snapshot: snap });
  if (historyStack.length > 50) historyStack.shift();
  redoStack = [];
  saveHistory(historyStack);
  updateHistoryButtons();
}

function applySnapshot(snapStr) {
  const parsed = normalizeState(JSON.parse(snapStr));
  if (!parsed) return;
  state = parsed;
  editingSection = null;
  openColorMenuId = null;
  fullEditorCardId = null;
  saveLocal();
  render();
}

function undoState() {
  if (!historyStack.length) return;
  const entry = historyStack.pop();
  redoStack.push({ label: entry.label, time: timeNowStr(), snapshot: JSON.stringify(state) });
  applySnapshot(entry.snapshot);
  saveHistory(historyStack);
  updateHistoryButtons();
  updateSavePill(`Deshecho ${timeNowStr()}`);
}

function redoState() {
  if (!redoStack.length) return;
  const entry = redoStack.pop();
  historyStack.push({ label: entry.label, time: timeNowStr(), snapshot: JSON.stringify(state) });
  applySnapshot(entry.snapshot);
  saveHistory(historyStack);
  updateHistoryButtons();
  updateSavePill(`Rehecho ${timeNowStr()}`);
}

function getActiveBoard() {
  let b = state.boards.find(x => x.id === state.activeBoardId);
  if (!b) {
    b = state.boards[0];
    state.activeBoardId = b.id;
  }
  return b;
}

function findCardById(cardId) {
  for (const b of state.boards) {
    const found = b.cards.find(c => c.id === cardId);
    if (found) return { board: b, card: found };
  }
  return null;
}

function autoGrow(el, minH = 22) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.max(minH, el.scrollHeight + 4) + 'px';
}

function autoGrowAll() {
  document.querySelectorAll('textarea.auto-field').forEach(ta => {
    autoGrow(ta, Number(ta.getAttribute('data-min-h') || 22));
  });
}

// ==================== SECTION FORMATTER ====================
function renderFormattedBody(card, { readOnlyPreview = false } = {}) {
  const raw = card.body || '';
  const folded = card.foldedSections || {};
  const isEditingThisCard = !readOnlyPreview && editingSection && editingSection.cardId === card.id;

  if (!raw.trim()) {
    if (isEditingThisCard && editingSection.secKey === 'intro') {
      return `
        <div data-editing-sec="${card.id}:intro" class="sec-edit-box">
          <textarea data-edit-sec-intro="${card.id}" data-min-h="46" rows="3" placeholder="Texto o /* subtitulo */..." class="auto-field sec-inp"></textarea>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" data-action="done-edit-sec" class="full-btn dark" style="padding:3px 8px;">${SVG.check}</button>
          </div>
        </div>
      `;
    }
    if (readOnlyPreview) {
      return '<div class="sec-placeholder">Sin contenido todavia.</div>';
    }
    return `<div data-start-edit-sec="intro" data-id="${card.id}" class="sec-placeholder">Toca para escribir o pulsa el lapiz arriba</div>`;
  }

  const { intro, sections } = parseBodySections(raw);
  const chunks = [];
  let hasAbove = false;

  if (isEditingThisCard && editingSection.secKey === 'intro') {
    chunks.push(`
      <div data-editing-sec="${card.id}:intro" class="sec-edit-box" style="margin-bottom:8px;">
        <textarea data-edit-sec-intro="${card.id}" data-min-h="40" rows="2" class="auto-field sec-inp">${esc(intro)}</textarea>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" data-action="done-edit-sec" class="full-btn dark" style="padding:3px 8px;">${SVG.check}</button>
        </div>
      </div>
    `);
    hasAbove = true;
  } else if (intro.trim()) {
    const attr = readOnlyPreview ? '' : `data-start-edit-sec="intro" data-id="${card.id}"`;
    chunks.push(`<div ${attr} class="sec-body-text">${formatInlineText(intro)}</div>`);
    hasAbove = true;
  }

  sections.forEach((sec, idx) => {
    const isEditingThisSec = isEditingThisCard && editingSection.secKey === sec.key;
    const isSecFolded = !isEditingThisSec && Boolean(folded[sec.key]);
    const topMargin = (hasAbove || idx > 0) ? 'margin-top:16px;' : 'margin-top:2px;';
    const bottomMargin = isSecFolded ? 'margin-bottom:8px;' : 'margin-bottom:4px;';
    const headingHtml = esc(sec.heading || 'Subtitulo').replace(/\n/g, '<br>');

    if (isEditingThisSec) {
      chunks.push(`
        <div data-editing-sec="${card.id}:${sec.key}" class="sec-edit-box" style="${topMargin}margin-bottom:6px;">
          <div class="sec-edit-head">
            <textarea data-edit-sec-heading="${card.id}" data-sec="${sec.key}" data-min-h="20" rows="1" placeholder="Subtitulo..." class="auto-field sec-inp chalk-font" style="font-weight:800;flex:1;">${esc(sec.heading)}</textarea>
            <button type="button" data-action="del-sec" data-id="${card.id}" data-sec="${sec.key}" class="card-act-btn danger" title="Borrar bloque">${SVG.trash}</button>
            <button type="button" data-action="done-edit-sec" class="full-btn dark" style="padding:3px 7px;" title="Listo">${SVG.check}</button>
          </div>
          <textarea data-edit-sec-content="${card.id}" data-sec="${sec.key}" data-min-h="42" rows="2" placeholder="Texto del bloque..." class="auto-field sec-inp">${esc(sec.content.replace(/^\n+/, ''))}</textarea>
        </div>
      `);
    } else {
      chunks.push(`
        <div class="sec-header-row" style="${topMargin}${bottomMargin}">
          <button type="button" data-action="toggle-sec" data-id="${card.id}" data-sec="${sec.key}" class="sec-toggle-btn chalk-font">
            <span>${headingHtml}</span>
            <span>${isSecFolded ? SVG.chevRight : SVG.chevDown}</span>
          </button>
          ${readOnlyPreview ? '' : `<button type="button" data-start-edit-sec="${sec.key}" data-id="${card.id}" class="card-act-btn" title="Editar bloque">${SVG.pencil}</button>`}
        </div>
      `);

      if (!isSecFolded) {
        const attr = readOnlyPreview ? '' : `data-start-edit-sec="${sec.key}" data-id="${card.id}"`;
        if (sec.content.trim()) {
          chunks.push(`<div ${attr} class="sec-body-text">${formatInlineText(sec.content)}</div>`);
        } else if (!readOnlyPreview) {
          chunks.push(`<div ${attr} class="sec-placeholder">+ Escribir aqui</div>`);
        }
      }
    }
    hasAbove = true;
  });

  return chunks.join('');
}

// ==================== RENDER ====================
function renderTabs() {
  const el = document.getElementById('board-tabs');
  el.innerHTML = state.boards.map(b => {
    const active = b.id === state.activeBoardId;
    return `
      <button type="button" data-board-tab="${b.id}" class="tab-btn ${active ? 'active' : ''}">
        <span class="tab-dot" style="background-color:${b.accent};"></span>
        <span class="chalk-font">${esc(b.name)}</span>
        <span class="tab-count">${b.cards.length}</span>
      </button>
    `;
  }).join('');
}

function countCardWords(body) {
  const cleaned = String(body || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/##|__/g, '')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function renderPovBadges(pov) {
  const list = Array.isArray(pov) ? pov : [];
  if (!list.length) return '';
  return list.map(k => {
    const isW = k === 'W';
    const label = isW ? 'Williams' : 'Evelyn';
    const icon = isW ? SVG.povW : SVG.povE;
    return `<span class="card-pov-item" title="POV: ${label}">${icon}<span>${label}</span></span>`;
  }).join('');
}

function togglePovValue(list, key) {
  const cur = Array.isArray(list) ? list : [];
  const next = cur.includes(key) ? cur.filter(x => x !== key) : [...cur, key];
  return normalizePov(next);
}

function renderPovPickerButtons(activePov, dataAttr, swapAttr) {
  const list = Array.isArray(activePov) ? activePov : [];
  const order = list.length === 2 ? list : ['W', 'E'];
  const btns = order.map(k => {
    const isW = k === 'W';
    const label = isW ? 'Williams' : 'Evelyn';
    const icon = isW ? SVG.povW : SVG.povE;
    const isSel = list.includes(k);
    return `<button type="button" ${dataAttr}="${k}" class="pov-opt ${isSel ? 'selected' : ''}" title="POV ${label}">${icon}<span>${label}</span></button>`;
  }).join('');
  const swapBtn = list.length === 2
    ? `<button type="button" ${swapAttr}="1" class="pov-swap-btn" title="Invertir orden (${list.join(' -> ')})">Invertir orden</button>`
    : '';
  return btns + swapBtn;
}

function renderActiveBoard() {
  const boardObj = getActiveBoard();
  const boardEl = document.getElementById('board');
  const q = searchQuery.trim().toLowerCase();

  boardEl.innerHTML = boardObj.columns.map(col => {
    const list = boardObj.cards.filter(c => {
      if (c.col !== col.id) return false;
      if (!q) return true;
      const povWords = (c.pov || []).map(k => (k === 'W' ? 'williams' : 'evelyn')).join(' ');
      return (c.title + ' ' + c.body + ' ' + povWords).toLowerCase().includes(q);
    });

    const chapterChildCounts = new Map();
    const chapterWordCounts = new Map();
    const chapterAnyExpanded = new Map();
    let activeChapId = null;
    list.forEach(c => {
      if (c.type === 'chapter') {
        activeChapId = c.id;
        chapterChildCounts.set(c.id, 0);
        chapterWordCounts.set(c.id, 0);
        chapterAnyExpanded.set(c.id, false);
      } else if (activeChapId) {
        chapterChildCounts.set(activeChapId, (chapterChildCounts.get(activeChapId) || 0) + 1);
        chapterWordCounts.set(activeChapId, (chapterWordCounts.get(activeChapId) || 0) + countCardWords(c.body));
        if (!c.collapsed) chapterAnyExpanded.set(activeChapId, true);
      }
    });

    let currentChapterId = null;
    const cardsHtml = list.length ? list.map(card => {
      if (card.type === 'chapter') {
        currentChapterId = card.id;
        const cnt = chapterChildCounts.get(card.id) || 0;
        const chapWords = chapterWordCounts.get(card.id) || 0;
        const anyOpen = chapterAnyExpanded.get(card.id);
        return `
          <article class="chapter-divider-card" data-card-id="${card.id}">
            <span class="drag-handle card-grip" style="color:rgba(248,250,252,0.75);" data-drag-card="${card.id}" title="Mover separador">${SVG.grip}</span>
            <span class="chapter-div-tag">CAP</span>
            <textarea data-edit-field="title" data-id="${card.id}" data-min-h="18" rows="1" placeholder="Nombre del capitulo..." class="auto-field chapter-div-inp chalk-font">${esc(card.title)}</textarea>
            <span class="chapter-words-pill" data-chapter-words="${card.id}" title="${chapWords} palabras en este capitulo">${chapWords} pal.</span>
            <span class="chapter-count-pill" title="Posits en este capitulo">${cnt}</span>
            ${cnt > 0 ? `<button type="button" data-action="toggle-chapter-group" data-id="${card.id}" class="card-act-btn" title="${anyOpen ? 'Plegar posits del capitulo' : 'Desplegar posits del capitulo'}">${anyOpen ? SVG.minus : SVG.expand}</button>` : ''}
            <button type="button" data-action="del" data-id="${card.id}" class="card-act-btn danger" title="Quitar separador">${SVG.close}</button>
          </article>
        `;
      }

      const theme = NOTE_COLORS[card.color] || NOTE_COLORS.yellow;
      const isCollapsed = Boolean(card.collapsed);
      const isCompleted = Boolean(card.completed);
      const cardPov = Array.isArray(card.pov) ? card.pov : [];
      const povBadgesHtml = renderPovBadges(cardPov);
      const wordCount = countCardWords(card.body);
      const groupCls = currentChapterId ? 'in-chapter-group' : '';
      const doneCls = isCompleted ? 'is-completed' : '';
      const swatchesHtml = (openColorMenuId === card.id) ? `
        <div class="swatch-row">
          ${Object.entries(NOTE_COLORS).map(([ck, cv]) => `
            <button type="button" data-pick-color="${ck}" data-id="${card.id}"
                    class="swatch-dot ${card.color === ck ? 'selected' : ''}"
                    style="background-color:${cv.bg};" title="${cv.label}"></button>
          `).join('')}
        </div>
      ` : '';

      return `
        <article class="postit-note ${groupCls} ${doneCls}" style="background-color:${theme.bg};" data-card-id="${card.id}">
          <div class="card-meta-row">
            <div class="card-pov-row">${povBadgesHtml}</div>
            <div class="card-meta-right">
              <span class="card-word-count" data-word-count="${card.id}" title="${wordCount} palabras">${wordCount} pal.</span>
              <button type="button" data-action="toggle-complete" data-id="${card.id}" class="card-done-btn ${isCompleted ? 'done' : ''}" title="${isCompleted ? 'Marcar pendiente' : 'Marcar completado'}" aria-pressed="${isCompleted}">${isCompleted ? SVG.doneChecked : SVG.doneEmpty}</button>
            </div>
          </div>
          <div class="card-head ${isCollapsed ? '' : 'expanded'}">
            <span class="drag-handle card-grip" data-drag-card="${card.id}" title="Mover">${SVG.grip}</span>
            <textarea data-edit-field="title" data-id="${card.id}" data-min-h="20" rows="1" placeholder="Titulo..." class="auto-field card-title-inp chalk-font">${esc(card.title)}</textarea>
            <button type="button" data-action="open-full" data-id="${card.id}" class="card-act-btn" title="Abrir hoja completa">${SVG.pencil}</button>
            <button type="button" data-action="toggle-collapse" data-id="${card.id}" class="card-act-btn" title="${isCollapsed ? 'Desplegar' : 'Plegar'}">${isCollapsed ? SVG.expand : SVG.minus}</button>
            <button type="button" data-action="del" data-id="${card.id}" class="card-act-btn danger" title="Eliminar">${SVG.close}</button>
          </div>
          ${swatchesHtml}
          ${isCollapsed ? '' : renderFormattedBody(card)}
          <span class="fold-corner" style="background-color:${theme.fold};"></span>
        </article>
      `;
    }).join('') : '<div class="empty-drop chalk-font">Arrastra un posit o pulsa + Anadir</div>';

    const colW = col.width ? Math.min(760, Math.max(220, Number(col.width))) : 290;

    return `
      <section class="col-section" style="width:min(${colW}px, 85vw);" data-col-id="${col.id}">
        <div class="col-header">
          <span class="drag-handle card-grip" data-drag-col="${col.id}" style="color:rgba(248,250,252,0.72);" title="Mover columna">${SVG.grip}</span>
          <div class="col-titles">
            <input type="text" data-edit-col-title="${col.id}" value="${esc(col.title)}" class="col-title-inp chalk-font" />
            <input type="text" data-edit-col-sub="${col.id}" value="${esc(col.subtitle)}" class="col-sub-inp chalk-font" />
          </div>
          ${boardObj.columns.length > 1 ? `<button type="button" data-del-col="${col.id}" class="card-act-btn danger" style="color:rgba(248,250,252,0.65);" title="Eliminar columna">${SVG.close}</button>` : ''}
        </div>
        <div class="col-dropzone" data-dropzone="${col.id}">${cardsHtml}</div>
        <div class="col-footer">
          <button type="button" data-quick-add="${col.id}" class="btn-add-card chalk-font">+ Anadir posit</button>
          <button type="button" data-quick-add-chapter="${col.id}" class="btn-add-chapter chalk-font" title="Crear separador de capitulo arrastrable">+ Capitulo</button>
        </div>
      </section>
      <div class="col-resizer" data-resize-col="${col.id}" title="Deslizar ancho">
        <div class="col-resizer-line"></div>
      </div>
    `;
  }).join('');

  autoGrowAll();
  requestAnimationFrame(() => autoGrowAll());

  // Card Title input
  boardEl.querySelectorAll('textarea[data-edit-field="title"]').forEach(ta => {
    ta.addEventListener('input', e => {
      autoGrow(e.target, 20);
      const id = e.target.getAttribute('data-id');
      const card = boardObj.cards.find(x => x.id === id);
      if (card) {
        card.title = e.target.value;
        saveLocal();
      }
    });
  });

  // Per-section inline editor
  if (editingSection) {
    const activeKey = `${editingSection.cardId}:${editingSection.secKey}`;
    const secWrap = boardEl.querySelector(`[data-editing-sec="${activeKey}"]`);
    if (secWrap) {
      const card = boardObj.cards.find(x => x.id === editingSection.cardId);
      const initialParsed = card ? parseBodySections(card.body) : { intro: '', sections: [] };
      const baseIntro = initialParsed.intro;
      const baseSections = initialParsed.sections;
      const targetIdx = baseSections.findIndex(s => s.key === editingSection.secKey);

      const refreshCardAndChapterWordCounts = () => {
        if (!card) return;
        const wcEl = boardEl.querySelector(`[data-word-count="${card.id}"]`);
        if (wcEl) {
          const wc = countCardWords(card.body);
          wcEl.textContent = `${wc} pal.`;
          wcEl.title = `${wc} palabras`;
        }
        const colCards = boardObj.cards.filter(c => c.col === card.col);
        let curChap = null;
        const totals = new Map();
        colCards.forEach(c => {
          if (c.type === 'chapter') {
            curChap = c.id;
            totals.set(curChap, 0);
          } else if (curChap) {
            totals.set(curChap, (totals.get(curChap) || 0) + countCardWords(c.body));
          }
        });
        totals.forEach((tot, chapId) => {
          const el = boardEl.querySelector(`[data-chapter-words="${chapId}"]`);
          if (el) {
            el.textContent = `${tot} pal.`;
            el.title = `${tot} palabras en este capitulo`;
          }
        });
      };

      const commitSection = (allowEmptyHeading = true) => {
        if (!card) return;
        if (editingSection.secKey === 'intro') {
          const taIntro = secWrap.querySelector('textarea[data-edit-sec-intro]');
          if (taIntro) {
            card.body = serializeBodySections(taIntro.value, baseSections, allowEmptyHeading);
            refreshCardAndChapterWordCounts();
            saveLocal();
          }
          return;
        }
        if (targetIdx !== -1) {
          const taHead = secWrap.querySelector('textarea[data-edit-sec-heading]');
          const taBody = secWrap.querySelector('textarea[data-edit-sec-content]');
          const updated = baseSections.map((s, i) => {
            if (i !== targetIdx) return s;
            return {
              ...s,
              heading: taHead ? taHead.value : s.heading,
              content: taBody ? taBody.value : s.content
            };
          });
          card.body = serializeBodySections(baseIntro, updated, allowEmptyHeading);
          refreshCardAndChapterWordCounts();
          saveLocal();
        }
      };

      const finishSection = () => {
        commitSection(false);
        if (focusBeforeSnap && focusBeforeSnap !== JSON.stringify(state)) {
          pushHistory('Edicion de bloque', focusBeforeSnap);
        }
        focusBeforeSnap = null;
        editingSection = null;
        renderActiveBoard();
      };

      secWrap.querySelectorAll('textarea').forEach(ta => {
        ta.addEventListener('input', e => {
          autoGrow(e.target, Number(e.target.getAttribute('data-min-h') || 22));
          commitSection(true);
        });
        ta.addEventListener('keydown', e => {
          if (ta.hasAttribute('data-edit-sec-heading') && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            if (!ta.value.trim()) finishSection();
            else {
              const taBody = secWrap.querySelector('textarea[data-edit-sec-content]');
              if (taBody) taBody.focus();
              else finishSection();
            }
            return;
          }
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            finishSection();
          }
        });
        ta.addEventListener('blur', () => {
          setTimeout(() => {
            if (!editingSection || `${editingSection.cardId}:${editingSection.secKey}` !== activeKey) return;
            if (!document.getElementById('confirm-modal').classList.contains('hidden')) return;
            const activeEl = document.activeElement;
            if (activeEl && activeEl.closest && activeEl.closest(`[data-editing-sec="${activeKey}"]`)) return;
            finishSection();
          }, 110);
        });
      });

      const targetTa = secWrap.querySelector('textarea[data-edit-sec-content], textarea[data-edit-sec-intro], textarea[data-edit-sec-heading]');
      if (targetTa && !secWrap.contains(document.activeElement)) {
        targetTa.focus();
        targetTa.setSelectionRange(targetTa.value.length, targetTa.value.length);
      }
    }
  }

  boardEl.querySelectorAll('input[data-edit-col-title]').forEach(inp => {
    inp.addEventListener('input', e => {
      const col = boardObj.columns.find(x => x.id === e.target.getAttribute('data-edit-col-title'));
      if (col) {
        col.title = e.target.value;
        saveLocal();
      }
    });
  });

  boardEl.querySelectorAll('input[data-edit-col-sub]').forEach(inp => {
    inp.addEventListener('input', e => {
      const col = boardObj.columns.find(x => x.id === e.target.getAttribute('data-edit-col-sub'));
      if (col) {
        col.subtitle = e.target.value;
        saveLocal();
      }
    });
  });

  boardEl.querySelectorAll('textarea, input[data-edit-col-title], input[data-edit-col-sub]').forEach(el => {
    el.addEventListener('focus', () => {
      if (!focusBeforeSnap) focusBeforeSnap = JSON.stringify(state);
    });
    if (!el.closest('[data-editing-sec]')) {
      el.addEventListener('blur', () => {
        if (focusBeforeSnap && focusBeforeSnap !== JSON.stringify(state)) {
          pushHistory('Edicion de texto', focusBeforeSnap);
        }
        focusBeforeSnap = null;
      });
    }
  });
}

function render() {
  renderTabs();
  renderActiveBoard();
  refreshNewColSelect();
  renderFullEditor();
}

// ==================== FULL-PAGE POST-IT EDITOR ====================
function extractLiveEditorText(root) {
  let out = '';
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.nodeValue || '';
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
      if (!node.hasAttribute('data-sentinel')) out += '\n';
      return;
    }
    const isBlock = node !== root && node.nodeType === Node.ELEMENT_NODE && (node.tagName === 'DIV' || node.tagName === 'P');
    if (isBlock && out.length > 0 && !out.endsWith('\n')) out += '\n';
    node.childNodes.forEach(walk);
  };
  walk(root);
  return out.replace(/\r\n?/g, '\n');
}

function getLiveEditorOffsets(root) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
    const len = extractLiveEditorText(root).length;
    return { start: len, end: len };
  }
  const range = sel.getRangeAt(0);
  const measureOffset = (container, offset) => {
    try {
      const pre = document.createRange();
      pre.selectNodeContents(root);
      pre.setEnd(container, offset);
      return extractLiveEditorText(pre.cloneContents()).length;
    } catch (e) {
      return extractLiveEditorText(root).length;
    }
  };
  const a = measureOffset(range.startContainer, range.startOffset);
  const b = range.collapsed ? a : measureOffset(range.endContainer, range.endOffset);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

function setLiveEditorOffsets(root, start, end = start) {
  const resolvePoint = (target) => {
    let remaining = Math.max(0, target);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    let lastText = null;
    while ((node = walker.nextNode())) {
      lastText = node;
      const len = (node.nodeValue || '').length;
      if (remaining <= len) {
        return { node, offset: remaining };
      }
      remaining -= len;
    }
    if (lastText) return { node: lastText, offset: (lastText.nodeValue || '').length };
    return { node: root, offset: 0 };
  };

  const p1 = resolvePoint(start);
  const p2 = start === end ? p1 : resolvePoint(end);
  const range = document.createRange();
  range.setStart(p1.node, p1.offset);
  range.setEnd(p2.node, p2.offset);
  const sel = window.getSelection();
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

function openFullEditor(cardId) {
  const found = findCardById(cardId);
  if (!found) return;
  if (found.card.collapsed) found.card.collapsed = false;
  focusBeforeSnap = JSON.stringify(state);
  fullEditorCardId = cardId;
  fullShowColors = false;
  editorUndoStack = [];
  editorRedoStack = [];
  editorLastUndoAt = 0;
  if (window.innerWidth < 900 && fullEditorMode === 'split') fullEditorMode = 'edit';
  renderFullEditor();
}

function closeFullEditor() {
  if (!fullEditorCardId) return;
  if (focusBeforeSnap && focusBeforeSnap !== JSON.stringify(state)) {
    pushHistory('Edicion en hoja completa', focusBeforeSnap);
  }
  focusBeforeSnap = null;
  fullEditorCardId = null;
  fullShowColors = false;
  editorUndoStack = [];
  editorRedoStack = [];
  render();
}

function renderFullEditor() {
  const wrap = document.getElementById('full-editor');
  if (!fullEditorCardId) {
    wrap.classList.add('hidden');
    return;
  }

  const found = findCardById(fullEditorCardId);
  if (!found) {
    fullEditorCardId = null;
    wrap.classList.add('hidden');
    return;
  }

  const { card } = found;
  const theme = NOTE_COLORS[card.color] || NOTE_COLORS.yellow;
  wrap.classList.remove('hidden');
  wrap.style.backgroundColor = theme.bg;

  const isWide = window.innerWidth >= 900;
  const mode = (!isWide && fullEditorMode === 'split') ? 'edit' : fullEditorMode;
  const cardPov = Array.isArray(card.pov) ? card.pov : [];

  wrap.innerHTML = `
    <div class="full-topbar">
      <div class="full-title-stack">
        <div class="pov-picker">
          <button type="button" id="full-back" class="full-btn dark">Volver</button>
          ${renderPovPickerButtons(cardPov, 'data-full-pov', 'data-full-swap-pov')}
        </div>
        <div class="full-title-row">
          <input type="text" id="full-title-inp" value="${esc(card.title)}" placeholder="Titulo..." class="full-title-inp chalk-font ${card.completed ? 'is-completed' : ''}" />
        </div>
      </div>
      <div class="full-controls">
        <button type="button" id="full-cloud-save" class="full-btn dark">Guardar</button>
        <button type="button" id="full-done-btn" class="full-btn ${card.completed ? 'done' : ''}" title="${card.completed ? 'Marcar pendiente' : 'Marcar completado'}">${SVG.check} ${card.completed ? 'Completado' : 'Completar'}</button>
        <button type="button" id="full-color-btn" class="full-btn ${fullShowColors ? 'active' : ''}">Color</button>
        <button type="button" id="full-add-sub" class="full-btn">+ Subtitulo</button>
        <button type="button" data-full-mode="edit" class="full-btn ${mode === 'edit' ? 'active' : ''}">Editar</button>
        <button type="button" data-full-mode="preview" class="full-btn ${mode === 'preview' ? 'active' : ''}">Vista</button>
        ${isWide ? `<button type="button" data-full-mode="split" class="full-btn ${mode === 'split' ? 'active' : ''}">Dividido</button>` : ''}
      </div>
    </div>

    ${fullShowColors ? `
      <div class="full-swatch-bar">
        ${Object.entries(NOTE_COLORS).map(([ck, cv]) => `
          <button type="button" data-full-color="${ck}" class="swatch-dot ${card.color === ck ? 'selected' : ''}" style="background-color:${cv.bg};width:24px;height:24px;" title="${cv.label}"></button>
        `).join('')}
      </div>
    ` : ''}

    <div class="full-workspace ${mode === 'split' ? 'split' : ''}">
      ${(mode === 'edit' || mode === 'split') ? `
        <div class="full-pane full-pane-edit">
          <div class="full-doc-sheet" id="full-doc-sheet">
            <div id="full-body-ed" class="full-live-editor ${!card.body ? 'is-empty' : ''}" contenteditable="true" spellcheck="true" lang="es" data-placeholder="Escribe aqui... Usa /* subtitulo */, ##negrita##, __cursiva__">${formatLiveEditorHtml(card.body)}</div>
          </div>
        </div>
      ` : ''}
      ${(mode === 'preview' || mode === 'split') ? `
        <div class="full-pane">
          <div id="full-preview-box" class="full-preview-box">${renderFormattedBody(card, { readOnlyPreview: true })}</div>
        </div>
      ` : ''}
    </div>
  `;

  document.getElementById('full-back').addEventListener('click', closeFullEditor);
  document.getElementById('full-cloud-save').addEventListener('click', e => handleCloudSave(e.currentTarget));
  document.getElementById('full-done-btn').addEventListener('click', () => {
    card.completed = !card.completed;
    saveLocal();
    renderFullEditor();
  });
  document.getElementById('full-color-btn').addEventListener('click', () => {
    fullShowColors = !fullShowColors;
    renderFullEditor();
  });

  wrap.querySelectorAll('[data-full-pov]').forEach(btn => {
    btn.addEventListener('click', () => {
      card.pov = togglePovValue(card.pov, btn.getAttribute('data-full-pov'));
      saveLocal();
      renderFullEditor();
    });
  });

  wrap.querySelectorAll('[data-full-swap-pov]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (Array.isArray(card.pov) && card.pov.length === 2) {
        card.pov = [card.pov[1], card.pov[0]];
        saveLocal();
        renderFullEditor();
      }
    });
  });

  wrap.querySelectorAll('[data-full-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      card.color = btn.getAttribute('data-full-color');
      fullShowColors = false;
      saveLocal();
      renderFullEditor();
    });
  });

  wrap.querySelectorAll('[data-full-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      fullEditorMode = btn.getAttribute('data-full-mode');
      renderFullEditor();
    });
  });

  const fullTitle = document.getElementById('full-title-inp');
  fullTitle.addEventListener('input', e => {
    card.title = e.target.value;
    saveLocal();
  });

  const fullEd = document.getElementById('full-body-ed');
  const fullSheet = document.getElementById('full-doc-sheet');
  let isComposing = false;

  const pushEditorUndo = (text, offset, force = false) => {
    const now = Date.now();
    if (!force && editorUndoStack.length && (now - editorLastUndoAt) < 450) return;
    if (editorUndoStack.length && editorUndoStack[editorUndoStack.length - 1].text === text) return;
    editorUndoStack.push({ text, offset });
    if (editorUndoStack.length > 80) editorUndoStack.shift();
    editorRedoStack = [];
    editorLastUndoAt = now;
  };

  const syncEditorRender = (newText, caretStart, caretEnd = caretStart) => {
    card.body = newText;
    saveLocal();
    if (fullEd) {
      const pane = fullEd.closest('.full-pane');
      const prevScroll = pane ? pane.scrollTop : 0;
      fullEd.classList.toggle('is-empty', !newText);
      fullEd.innerHTML = formatLiveEditorHtml(newText);
      setLiveEditorOffsets(fullEd, caretStart, caretEnd);
      if (pane) pane.scrollTop = prevScroll;
    }
    const pv = document.getElementById('full-preview-box');
    if (pv) pv.innerHTML = renderFormattedBody(card, { readOnlyPreview: true });
  };

  if (fullSheet && fullEd) {
    fullSheet.addEventListener('click', e => {
      if (e.target === fullSheet) {
        fullEd.focus();
        const len = (card.body || '').length;
        setLiveEditorOffsets(fullEd, len, len);
      }
    });
  }

  if (fullEd) {
    fullEd.addEventListener('compositionstart', () => { isComposing = true; });
    fullEd.addEventListener('compositionend', () => {
      isComposing = false;
      const { start, end } = getLiveEditorOffsets(fullEd);
      const nextText = extractLiveEditorText(fullEd);
      syncEditorRender(nextText, start, end);
    });

    fullEd.addEventListener('beforeinput', e => {
      if (isComposing) return;
      const { start, end } = getLiveEditorOffsets(fullEd);
      if (start === end) return;
      const cur = card.body || '';
      if (e.inputType === 'insertText' && typeof e.data === 'string') {
        e.preventDefault();
        pushEditorUndo(cur, start, true);
        const nextText = cur.slice(0, start) + e.data + cur.slice(end);
        syncEditorRender(nextText, start + e.data.length);
      } else if (e.inputType === 'deleteContentBackward' || e.inputType === 'deleteContentForward' || e.inputType === 'deleteByCut') {
        if (e.inputType === 'deleteByCut') return;
        e.preventDefault();
        pushEditorUndo(cur, start, true);
        const nextText = cur.slice(0, start) + cur.slice(end);
        syncEditorRender(nextText, start);
      }
    });

    fullEd.addEventListener('input', () => {
      if (isComposing) return;
      const { start, end } = getLiveEditorOffsets(fullEd);
      const nextText = extractLiveEditorText(fullEd);
      pushEditorUndo(card.body || '', Math.max(0, start - 1), false);
      syncEditorRender(nextText, start, end);
    });

    fullEd.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && !e.shiftKey && k === 'z') {
        e.preventDefault();
        e.stopPropagation();
        if (!editorUndoStack.length) return;
        const curOff = getLiveEditorOffsets(fullEd).start;
        editorRedoStack.push({ text: card.body || '', offset: curOff });
        const prev = editorUndoStack.pop();
        syncEditorRender(prev.text, prev.offset);
        return;
      }
      if (mod && (k === 'y' || (e.shiftKey && k === 'z'))) {
        e.preventDefault();
        e.stopPropagation();
        if (!editorRedoStack.length) return;
        const curOff = getLiveEditorOffsets(fullEd).start;
        editorUndoStack.push({ text: card.body || '', offset: curOff });
        const next = editorRedoStack.pop();
        syncEditorRender(next.text, next.offset);
        return;
      }
      if (mod && (k === 'b' || k === 'i' || k === 'u')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const { start, end } = getLiveEditorOffsets(fullEd);
        const cur = card.body || '';
        pushEditorUndo(cur, start, true);
        const nextText = cur.slice(0, start) + '\n' + cur.slice(end);
        syncEditorRender(nextText, start + 1);
      }
    });

    fullEd.addEventListener('paste', e => {
      e.preventDefault();
      const pasted = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\r\n?/g, '\n');
      const { start, end } = getLiveEditorOffsets(fullEd);
      const cur = card.body || '';
      pushEditorUndo(cur, start, true);
      const nextText = cur.slice(0, start) + pasted + cur.slice(end);
      syncEditorRender(nextText, start + pasted.length);
    });
  }

  document.getElementById('full-add-sub').addEventListener('click', () => {
    const cur = card.body || '';
    const snippet = (cur && !cur.endsWith('\n')) ? '\n/* Nuevo subtitulo */\n' : '/* Nuevo subtitulo */\n';
    if (fullEd) {
      const { start, end } = getLiveEditorOffsets(fullEd);
      pushEditorUndo(cur, start, true);
      const nextText = cur.slice(0, start) + snippet + cur.slice(end);
      fullEd.focus();
      syncEditorRender(nextText, start + snippet.length);
    } else {
      card.body = cur + snippet;
      fullEditorMode = 'edit';
      saveLocal();
      renderFullEditor();
    }
  });
}

// ==================== POINTER DRAG & DROP + RESIZE ====================
function clearDragVisuals() {
  document.querySelectorAll('.drag-source-dim').forEach(el => el.classList.remove('drag-source-dim'));
  document.querySelectorAll('.drop-line-top, .drop-line-bottom').forEach(el => el.classList.remove('drop-line-top', 'drop-line-bottom'));
  document.querySelectorAll('.col-target-glow').forEach(el => el.classList.remove('col-target-glow'));
  document.querySelectorAll('.col-drop-left, .col-drop-right').forEach(el => el.classList.remove('col-drop-left', 'col-drop-right'));
  document.querySelectorAll('.tab-drop-glow').forEach(el => el.classList.remove('tab-drop-glow'));
}

function makeGhost(sourceEl) {
  const g = sourceEl.cloneNode(true);
  const r = sourceEl.getBoundingClientRect();
  g.style.position = 'fixed';
  g.style.left = r.left + 'px';
  g.style.top = r.top + 'px';
  g.style.width = Math.min(r.width, 280) + 'px';
  g.style.zIndex = '9999';
  g.style.pointerEvents = 'none';
  g.style.transform = 'rotate(2deg) scale(1.03)';
  g.style.opacity = '0.94';
  document.body.appendChild(g);
  return g;
}

document.addEventListener('pointerdown', e => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  if (fullEditorCardId) return;

  const resizeHandle = e.target.closest('[data-resize-col]');
  if (resizeHandle) {
    e.preventDefault();
    const colId = resizeHandle.getAttribute('data-resize-col');
    const colObj = getActiveBoard().columns.find(c => c.id === colId);
    const colEl = document.querySelector(`section[data-col-id="${colId}"]`);
    if (colObj && colEl) {
      dragSession = {
        mode: 'resize-col',
        started: true,
        colObj,
        colEl,
        startX: e.clientX,
        startWidth: colEl.getBoundingClientRect().width,
        beforeSnap: JSON.stringify(state)
      };
    }
    return;
  }

  const colHandle = e.target.closest('[data-drag-col]');
  if (colHandle) {
    const colId = colHandle.getAttribute('data-drag-col');
    const colEl = colHandle.closest('section[data-col-id]');
    const r = colEl.getBoundingClientRect();
    dragSession = {
      mode: 'column',
      started: false,
      colId,
      sourceEl: colEl,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - r.left,
      offsetY: e.clientY - r.top,
      ghost: null,
      dropTarget: null
    };
    return;
  }

  const cardGrip = e.target.closest('[data-drag-card]');
  const cardEl = e.target.closest('[data-card-id]');
  if (cardEl && (cardGrip || !e.target.closest('button, input, textarea, [data-start-edit-sec], [data-editing-sec]'))) {
    const cardId = cardEl.getAttribute('data-card-id');
    const r = cardEl.getBoundingClientRect();
    dragSession = {
      mode: 'card',
      started: false,
      cardId,
      sourceEl: cardEl,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - r.left,
      offsetY: e.clientY - r.top,
      ghost: null,
      dropTarget: null
    };
  }
});

document.addEventListener('pointermove', e => {
  if (!dragSession) return;

  if (dragSession.mode === 'resize-col') {
    const w = Math.min(760, Math.max(220, Math.round(dragSession.startWidth + (e.clientX - dragSession.startX))));
    dragSession.colObj.width = w;
    dragSession.colEl.style.width = `min(${w}px, 85vw)`;
    autoGrowAll();
    return;
  }

  const dx = e.clientX - dragSession.startX;
  const dy = e.clientY - dragSession.startY;
  if (!dragSession.started) {
    if (Math.hypot(dx, dy) < 6) return;
    dragSession.started = true;
    dragSession.sourceEl.classList.add('drag-source-dim');
    dragSession.ghost = makeGhost(dragSession.sourceEl);
  }

  dragSession.ghost.style.left = (e.clientX - dragSession.offsetX) + 'px';
  dragSession.ghost.style.top = (e.clientY - dragSession.offsetY) + 'px';

  const boardScroll = document.getElementById('board');
  const br = boardScroll.getBoundingClientRect();
  if (e.clientX < br.left + 48) boardScroll.scrollLeft -= 14;
  else if (e.clientX > br.right - 48) boardScroll.scrollLeft += 14;

  clearDragVisuals();
  dragSession.sourceEl.classList.add('drag-source-dim');
  dragSession.dropTarget = null;

  const elUnder = document.elementFromPoint(e.clientX, e.clientY);
  if (!elUnder) return;

  if (dragSession.mode === 'column') {
    const targetCol = elUnder.closest('section[data-col-id]');
    if (targetCol && targetCol.getAttribute('data-col-id') !== dragSession.colId) {
      const r = targetCol.getBoundingClientRect();
      const isLeft = e.clientX < r.left + r.width / 2;
      targetCol.classList.add(isLeft ? 'col-drop-left' : 'col-drop-right');
      dragSession.dropTarget = { type: 'column', colId: targetCol.getAttribute('data-col-id'), pos: isLeft ? 'before' : 'after' };
    }
    return;
  }

  const tabBtn = elUnder.closest('[data-board-tab]');
  if (tabBtn) {
    const targetBoardId = tabBtn.getAttribute('data-board-tab');
    if (targetBoardId !== state.activeBoardId) {
      tabBtn.classList.add('tab-drop-glow');
      dragSession.dropTarget = { type: 'board', boardId: targetBoardId };
      return;
    }
  }

  const targetCard = elUnder.closest('[data-card-id]');
  if (targetCard && targetCard !== dragSession.sourceEl) {
    const r = targetCard.getBoundingClientRect();
    const isTop = e.clientY < r.top + r.height / 2;
    targetCard.classList.add(isTop ? 'drop-line-top' : 'drop-line-bottom');
    const targetColEl = targetCard.closest('section[data-col-id]');
    dragSession.dropTarget = {
      type: 'card',
      colId: targetColEl.getAttribute('data-col-id'),
      targetCardId: targetCard.getAttribute('data-card-id'),
      pos: isTop ? 'before' : 'after'
    };
    return;
  }

  const colSection = elUnder.closest('section[data-col-id]');
  if (colSection) {
    const dz = colSection.querySelector('.col-dropzone');
    if (dz) dz.classList.add('col-target-glow');
    dragSession.dropTarget = { type: 'col-end', colId: colSection.getAttribute('data-col-id') };
  }
});

document.addEventListener('pointerup', () => {
  if (!dragSession) return;
  const ds = dragSession;
  dragSession = null;

  if (ds.mode === 'resize-col') {
    if (Math.round(ds.startWidth) !== ds.colObj.width) {
      pushHistory('Ancho de columna', ds.beforeSnap);
    }
    saveLocal();
    autoGrowAll();
    return;
  }

  clearDragVisuals();
  if (ds.ghost && ds.ghost.parentNode) ds.ghost.parentNode.removeChild(ds.ghost);
  if (!ds.started || !ds.dropTarget) return;

  const boardObj = getActiveBoard();
  const dt = ds.dropTarget;

  if (ds.mode === 'column' && dt.type === 'column') {
    const fromIdx = boardObj.columns.findIndex(c => c.id === ds.colId);
    if (fromIdx === -1) return;
    pushHistory('Reordenar columnas');
    const [movedCol] = boardObj.columns.splice(fromIdx, 1);
    const toIdx = boardObj.columns.findIndex(c => c.id === dt.colId);
    if (toIdx === -1) boardObj.columns.push(movedCol);
    else boardObj.columns.splice(dt.pos === 'after' ? toIdx + 1 : toIdx, 0, movedCol);
    saveLocal();
    render();
    return;
  }

  if (ds.mode === 'card') {
    const idx = boardObj.cards.findIndex(c => c.id === ds.cardId);
    if (idx === -1) return;
    pushHistory(`Mover "${boardObj.cards[idx].title || 'posit'}"`);
    const [moved] = boardObj.cards.splice(idx, 1);

    if (dt.type === 'board') {
      const targetBoard = state.boards.find(b => b.id === dt.boardId);
      if (targetBoard && targetBoard.columns.length) {
        moved.col = targetBoard.columns[0].id;
        targetBoard.cards.push(moved);
        state.activeBoardId = targetBoard.id;
      } else {
        boardObj.cards.splice(idx, 0, moved);
      }
    } else if (dt.type === 'card') {
      moved.col = dt.colId;
      const tIdx = boardObj.cards.findIndex(c => c.id === dt.targetCardId);
      if (tIdx === -1) boardObj.cards.push(moved);
      else boardObj.cards.splice(dt.pos === 'after' ? tIdx + 1 : tIdx, 0, moved);
    } else if (dt.type === 'col-end') {
      moved.col = dt.colId;
      boardObj.cards.push(moved);
    }
    saveLocal();
    render();
  }
});

// ==================== MODALS & CONTROLS ====================
function askConfirm({ title, message, previewHtml = '', okLabel = 'Eliminar', onConfirm }) {
  confirmActionCallback = onConfirm;
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-msg').textContent = message;
  const prev = document.getElementById('confirm-preview');
  if (previewHtml) {
    prev.innerHTML = previewHtml;
    prev.classList.remove('hidden');
  } else {
    prev.innerHTML = '';
    prev.classList.add('hidden');
  }
  document.getElementById('confirm-ok').textContent = okLabel;
  document.getElementById('confirm-modal').classList.remove('hidden');
  document.getElementById('confirm-cancel').focus();
}

function closeConfirmModal() {
  document.getElementById('confirm-modal').classList.add('hidden');
  confirmActionCallback = null;
}

document.getElementById('confirm-cancel').addEventListener('click', closeConfirmModal);
document.getElementById('confirm-x').addEventListener('click', closeConfirmModal);
document.getElementById('confirm-ok').addEventListener('click', () => {
  const cb = confirmActionCallback;
  closeConfirmModal();
  if (cb) cb();
});

// New Post-it modal
function refreshNewColSelect() {
  const sel = document.getElementById('new-col');
  const boardObj = getActiveBoard();
  const prev = sel.value;
  sel.innerHTML = boardObj.columns.map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join('');
  if (prev && boardObj.columns.some(c => c.id === prev)) sel.value = prev;
}

function setModalColor(c) {
  modalColor = c;
  document.querySelectorAll('.new-color-opt').forEach(b => {
    b.classList.toggle('selected', b.getAttribute('data-c') === c);
  });
}

function renderModalPov() {
  const picker = document.getElementById('new-pov-picker');
  if (picker) {
    picker.innerHTML = renderPovPickerButtons(modalPov, 'data-pov', 'data-new-swap-pov');
  }
}

function openNewModal(colId) {
  refreshNewColSelect();
  if (colId) document.getElementById('new-col').value = colId;
  document.getElementById('new-title').value = '';
  document.getElementById('new-subtitle').value = '';
  document.getElementById('new-body').value = '';
  setModalColor('yellow');
  modalPov = [];
  renderModalPov();
  document.getElementById('new-modal').classList.remove('hidden');
  document.getElementById('new-title').focus();
}

function closeNewModal() {
  document.getElementById('new-modal').classList.add('hidden');
}

document.getElementById('new-pov-picker').addEventListener('click', e => {
  const swap = e.target.closest('[data-new-swap-pov]');
  if (swap && modalPov.length === 2) {
    modalPov = [modalPov[1], modalPov[0]];
    renderModalPov();
    return;
  }
  const btn = e.target.closest('[data-pov]');
  if (!btn) return;
  modalPov = togglePovValue(modalPov, btn.getAttribute('data-pov'));
  renderModalPov();
});

document.getElementById('new-color-picker').addEventListener('click', e => {
  const btn = e.target.closest('[data-c]');
  if (btn) setModalColor(btn.getAttribute('data-c'));
});
document.getElementById('new-close').addEventListener('click', closeNewModal);
document.getElementById('new-cancel').addEventListener('click', closeNewModal);
document.getElementById('new-save').addEventListener('click', () => {
  const title = document.getElementById('new-title').value.trim() || 'Nuevo posit';
  const sub = document.getElementById('new-subtitle').value.trim();
  let body = document.getElementById('new-body').value.trim();
  if (sub) body = body ? `/* ${sub} */\n${body}` : `/* ${sub} */`;
  pushHistory(`Crear "${title}"`);
  getActiveBoard().cards.push({
    id: uid(),
    col: document.getElementById('new-col').value,
    color: modalColor,
    pov: [...modalPov],
    title,
    body,
    completed: false,
    collapsed: false,
    foldedSections: {}
  });
  saveLocal();
  closeNewModal();
  render();
});

// Board tabs & clicks
document.getElementById('board-tabs').addEventListener('click', e => {
  const btn = e.target.closest('[data-board-tab]');
  if (!btn) return;
  state.activeBoardId = btn.getAttribute('data-board-tab');
  openColorMenuId = null;
  editingSection = null;
  saveLocal();
  render();
});

document.getElementById('board').addEventListener('dblclick', e => {
  const rh = e.target.closest('[data-resize-col]');
  if (!rh) return;
  const col = getActiveBoard().columns.find(c => c.id === rh.getAttribute('data-resize-col'));
  if (col && col.width) {
    pushHistory('Restablecer ancho');
    delete col.width;
    saveLocal();
    renderActiveBoard();
  }
});

document.getElementById('board').addEventListener('click', e => {
  const boardObj = getActiveBoard();

  const startSec = e.target.closest('[data-start-edit-sec]');
  if (startSec) {
    focusBeforeSnap = JSON.stringify(state);
    editingSection = {
      cardId: startSec.getAttribute('data-id'),
      secKey: startSec.getAttribute('data-start-edit-sec')
    };
    renderActiveBoard();
    return;
  }

  const qAdd = e.target.closest('[data-quick-add]');
  if (qAdd) {
    openNewModal(qAdd.getAttribute('data-quick-add'));
    return;
  }

  const qAddChap = e.target.closest('[data-quick-add-chapter]');
  if (qAddChap) {
    const colId = qAddChap.getAttribute('data-quick-add-chapter');
    const existingChaps = boardObj.cards.filter(c => c.type === 'chapter').length;
    const chCard = {
      id: uid('chap'),
      type: 'chapter',
      col: colId,
      color: 'yellow',
      pov: [],
      title: `Capitulo ${existingChaps + 1}`,
      body: '',
      collapsed: false,
      foldedSections: {}
    };
    pushHistory(`Nuevo separador "${chCard.title}"`);
    boardObj.cards.push(chCard);
    saveLocal();
    renderActiveBoard();
    requestAnimationFrame(() => {
      const inp = document.getElementById('board').querySelector(`textarea[data-id="${chCard.id}"][data-edit-field="title"]`);
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
    return;
  }

  const delCol = e.target.closest('[data-del-col]');
  if (delCol) {
    const cid = delCol.getAttribute('data-del-col');
    const colObj = boardObj.columns.find(c => c.id === cid);
    const cnt = boardObj.cards.filter(c => c.col === cid).length;
    askConfirm({
      title: 'Eliminar columna',
      message: `Se borrara "${colObj ? colObj.title : ''}" y sus ${cnt} posits.`,
      onConfirm: () => {
        pushHistory('Eliminar columna');
        boardObj.columns = boardObj.columns.filter(c => c.id !== cid);
        boardObj.cards = boardObj.cards.filter(c => c.col !== cid);
        saveLocal();
        render();
      }
    });
    return;
  }

  const pickColor = e.target.closest('[data-pick-color]');
  if (pickColor) {
    const card = boardObj.cards.find(x => x.id === pickColor.getAttribute('data-id'));
    if (card) {
      pushHistory('Cambiar color');
      card.color = pickColor.getAttribute('data-pick-color');
      openColorMenuId = null;
      saveLocal();
      render();
    }
    return;
  }

  const toggleCardPov = e.target.closest('[data-toggle-card-pov]');
  if (toggleCardPov) {
    const card = boardObj.cards.find(x => x.id === toggleCardPov.getAttribute('data-id'));
    if (card) {
      pushHistory('Cambiar POV');
      card.pov = togglePovValue(card.pov, toggleCardPov.getAttribute('data-toggle-card-pov'));
      saveLocal();
      renderActiveBoard();
    }
    return;
  }

  const act = e.target.closest('[data-action]');
  if (!act) return;
  const action = act.getAttribute('data-action');
  const id = act.getAttribute('data-id');

  if (action === 'open-full') {
    openFullEditor(id);
  } else if (action === 'toggle-complete') {
    const card = boardObj.cards.find(x => x.id === id);
    if (card) {
      pushHistory(card.completed ? 'Marcar pendiente' : 'Marcar completado');
      card.completed = !card.completed;
      saveLocal();
      renderActiveBoard();
    }
  } else if (action === 'toggle-color') {
    openColorMenuId = openColorMenuId === id ? null : id;
    renderActiveBoard();
  } else if (action === 'done-edit-sec') {
    if (editingSection) {
      const card = boardObj.cards.find(x => x.id === editingSection.cardId);
      if (card && editingSection.secKey !== 'intro') {
        const p = parseBodySections(card.body);
        card.body = serializeBodySections(p.intro, p.sections, false);
      }
    }
    if (focusBeforeSnap && focusBeforeSnap !== JSON.stringify(state)) {
      pushHistory('Edicion de bloque', focusBeforeSnap);
    }
    focusBeforeSnap = null;
    editingSection = null;
    saveLocal();
    renderActiveBoard();
  } else if (action === 'del-sec') {
    const card = boardObj.cards.find(x => x.id === id);
    const secKey = act.getAttribute('data-sec');
    if (!card || !secKey) return;
    const parsed = parseBodySections(card.body);
    const idx = parsed.sections.findIndex(s => s.key === secKey);
    if (idx === -1) return;
    const targetSec = parsed.sections[idx];
    const doRemove = () => {
      pushHistory(`Borrar bloque "${targetSec.heading || 'Subtitulo'}"`);
      parsed.sections.splice(idx, 1);
      card.body = serializeBodySections(parsed.intro, parsed.sections, false);
      if (card.foldedSections) delete card.foldedSections[secKey];
      editingSection = null;
      focusBeforeSnap = null;
      saveLocal();
      renderActiveBoard();
    };
    if (targetSec.content.trim()) {
      askConfirm({
        title: 'Borrar bloque',
        message: `Eliminar "${targetSec.heading || 'Subtitulo'}" y su texto?`,
        onConfirm: doRemove
      });
    } else {
      doRemove();
    }
  } else if (action === 'toggle-sec') {
    const card = boardObj.cards.find(x => x.id === id);
    const secKey = act.getAttribute('data-sec');
    if (!card || !secKey) return;
    if (!card.foldedSections || typeof card.foldedSections !== 'object') card.foldedSections = {};
    if (card.foldedSections[secKey]) {
      card.foldedSections[secKey] = false;
    } else {
      const { intro, sections } = parseBodySections(card.body);
      if (sections.length <= 1 && !intro.trim()) {
        card.collapsed = true;
        card.foldedSections[secKey] = false;
        if (editingSection && editingSection.cardId === id) editingSection = null;
        if (openColorMenuId === id) openColorMenuId = null;
      } else {
        card.foldedSections[secKey] = true;
      }
    }
    saveLocal();
    renderActiveBoard();
  } else if (action === 'toggle-chapter-group') {
    const colCards = boardObj.cards.filter(c => c.col === (boardObj.cards.find(x => x.id === id) || {}).col);
    const startIdx = colCards.findIndex(c => c.id === id);
    if (startIdx === -1) return;
    const groupCards = [];
    for (let i = startIdx + 1; i < colCards.length; i++) {
      if (colCards[i].type === 'chapter') break;
      groupCards.push(colCards[i]);
    }
    if (!groupCards.length) return;
    const anyOpen = groupCards.some(c => !c.collapsed);
    groupCards.forEach(c => { c.collapsed = anyOpen; });
    saveLocal();
    renderActiveBoard();
  } else if (action === 'toggle-collapse') {
    const card = boardObj.cards.find(x => x.id === id);
    if (card) {
      card.collapsed = !card.collapsed;
      if (!card.collapsed) {
        const { intro, sections } = parseBodySections(card.body);
        if (sections.length <= 1 && !intro.trim() && sections[0] && card.foldedSections) {
          card.foldedSections[sections[0].key] = false;
        }
      }
      if (card.collapsed && editingSection && editingSection.cardId === id) editingSection = null;
      if (card.collapsed && openColorMenuId === id) openColorMenuId = null;
      saveLocal();
      renderActiveBoard();
    }
  } else if (action === 'del') {
    const card = boardObj.cards.find(x => x.id === id);
    if (!card) return;
    const isChap = card.type === 'chapter';
    askConfirm({
      title: isChap ? 'Quitar separador de capitulo' : 'Eliminar posit',
      message: isChap ? 'Se quitara este separador (los posits debajo NO se borran).' : 'Confirmas eliminar este posit?',
      previewHtml: `<strong>${esc(card.title || '(Sin titulo)')}</strong>`,
      onConfirm: () => {
        pushHistory(`Eliminar "${card.title || 'posit'}"`);
        boardObj.cards = boardObj.cards.filter(c => c.id !== id);
        if (openColorMenuId === id) openColorMenuId = null;
        if (editingSection && editingSection.cardId === id) editingSection = null;
        saveLocal();
        render();
      }
    });
  }
});

// ==================== HAMBURGER DRAWER ====================
const drawer = document.getElementById('menu-drawer');
function openDrawer() { drawer.classList.remove('hidden'); }
function closeDrawer() { drawer.classList.add('hidden'); }

document.getElementById('btn-menu').addEventListener('click', openDrawer);
document.getElementById('drawer-close').addEventListener('click', closeDrawer);
drawer.addEventListener('click', e => {
  if (e.target === drawer) closeDrawer();
});

document.getElementById('search-input').addEventListener('input', e => {
  searchQuery = e.target.value;
  renderActiveBoard();
});

document.getElementById('btn-undo').addEventListener('click', undoState);
document.getElementById('btn-redo').addEventListener('click', redoState);

document.getElementById('btn-add-col').addEventListener('click', () => {
  closeDrawer();
  const title = prompt('Nombre de columna:', 'NUEVO BLOQUE');
  if (!title || !title.trim()) return;
  pushHistory(`Nueva columna "${title.trim()}"`);
  getActiveBoard().columns.push({ id: uid('col'), title: title.trim().toUpperCase(), subtitle: '' });
  saveLocal();
  render();
});

// History Modal
function openHistoryModal() {
  closeDrawer();
  const listEl = document.getElementById('history-list');
  if (!historyStack.length) {
    listEl.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:16px;">Sin cambios registrados.</div>';
  } else {
    listEl.innerHTML = historyStack.slice().reverse().map((item, revIdx) => {
      const realIdx = historyStack.length - 1 - revIdx;
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border-radius:10px;background:var(--bg-input);border:1px solid var(--border-ui);">
          <div>
            <div style="font-size:12px;font-weight:700;">${esc(item.label)}</div>
            <div style="font-size:11px;color:var(--text-muted);font-family:monospace;">${esc(item.time)}</div>
          </div>
          <button type="button" data-restore-idx="${realIdx}" class="btn-primary" style="padding:5px 10px;font-size:11px;">Restaurar</button>
        </div>
      `;
    }).join('');
  }
  document.getElementById('history-modal').classList.remove('hidden');
}

document.getElementById('btn-history').addEventListener('click', openHistoryModal);
document.getElementById('history-close').addEventListener('click', () => document.getElementById('history-modal').classList.add('hidden'));
document.getElementById('history-list').addEventListener('click', e => {
  const btn = e.target.closest('[data-restore-idx]');
  if (!btn) return;
  const entry = historyStack[Number(btn.getAttribute('data-restore-idx'))];
  if (!entry) return;
  pushHistory('Antes de restaurar');
  applySnapshot(entry.snapshot);
  document.getElementById('history-modal').classList.add('hidden');
});

// Export / Import
function buildExportText() {
  const lines = ['PIZARRAS - LIBRO 1', '='.repeat(32), ''];
  state.boards.forEach(b => {
    lines.push(`# ${b.name} (${b.subtitle})`);
    b.columns.forEach(col => {
      const list = b.cards.filter(c => c.col === col.id);
      lines.push(`  ## ${col.title}`);
      let noteIdx = 0;
      list.forEach(c => {
        if (c.type === 'chapter') {
          lines.push(`    === CAPITULO: ${c.title || 'Sin nombre'} ===`);
          noteIdx = 0;
          return;
        }
        noteIdx++;
        const body = (c.body || '').replace(/\n+/g, ' ');
        lines.push(`    ${noteIdx}. ${c.title}${body ? ' - ' + body : ''}`);
      });
    });
    lines.push('');
  });
  return lines.join('\n');
}

function dl(name, txt, mime) {
  const b = new Blob([txt], { type: mime });
  const u = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(u);
}

document.getElementById('btn-export').addEventListener('click', () => {
  closeDrawer();
  document.getElementById('export-textarea').value = buildExportText();
  document.getElementById('copy-fb').textContent = '';
  document.getElementById('export-modal').classList.remove('hidden');
});
document.getElementById('export-close').addEventListener('click', () => document.getElementById('export-modal').classList.add('hidden'));
document.getElementById('btn-copy-text').addEventListener('click', async () => {
  const ta = document.getElementById('export-textarea');
  const fb = document.getElementById('copy-fb');
  try {
    await navigator.clipboard.writeText(ta.value);
    fb.textContent = 'Copiado.';
  } catch (e) {
    ta.select();
    fb.textContent = 'Pulsa Ctrl+C.';
  }
});
document.getElementById('btn-download-txt').addEventListener('click', () => {
  dl('escaleta_novela.txt', document.getElementById('export-textarea').value, 'text/plain;charset=utf-8');
});
document.getElementById('btn-save-json').addEventListener('click', () => {
  closeDrawer();
  dl('pizarra.json', JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
});
document.getElementById('input-load-json').addEventListener('change', e => {
  closeDrawer();
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = ev => {
    try {
      const parsed = normalizeState(JSON.parse(ev.target.result));
      if (parsed) {
        pushHistory('Importar JSON');
        state = parsed;
        saveLocal();
        render();
      }
    } catch (err) {}
  };
  r.readAsText(f);
});

document.getElementById('btn-clear-board').addEventListener('click', () => {
  closeDrawer();
  const b = getActiveBoard();
  askConfirm({
    title: `Vaciar ${b.name}`,
    message: `Se quitaran ${b.cards.length} posits.`,
    onConfirm: () => {
      pushHistory(`Vaciar ${b.name}`);
      b.cards = [];
      saveLocal();
      render();
    }
  });
});

// ==================== GITHUB REPO SYNC ====================
const ghModal = document.getElementById('gh-modal');
function openGhModal(msg = '') {
  closeDrawer();
  const cfg = getGitHubConfig();
  document.getElementById('gh-owner').value = cfg.owner;
  document.getElementById('gh-repo').value = cfg.repo;
  document.getElementById('gh-branch').value = cfg.branch;
  document.getElementById('gh-token').value = cfg.token;
  document.getElementById('gh-msg').textContent = msg;
  ghModal.classList.remove('hidden');
}

document.getElementById('btn-gh-config').addEventListener('click', () => openGhModal(''));

const bookReader = createBookReader({
  openGhModal: msg => openGhModal(msg),
  updateSavePill: txt => updateSavePill(txt),
  getBoardState: () => state
});
document.getElementById('btn-open-book').addEventListener('click', () => {
  closeDrawer();
  bookReader.open();
});
document.getElementById('gh-close').addEventListener('click', () => ghModal.classList.add('hidden'));
document.getElementById('gh-save-cfg').addEventListener('click', async () => {
  const cfg = {
    owner: document.getElementById('gh-owner').value.trim() || 'paucg06',
    repo: document.getElementById('gh-repo').value.trim() || 'Novela',
    branch: document.getElementById('gh-branch').value.trim() || 'main',
    token: document.getElementById('gh-token').value.trim()
  };
  saveGitHubConfig(cfg);
  ghModal.classList.add('hidden');
  if (cfg.token) await handleCloudSave();
});

async function handleCloudSave(extraBtn = null) {
  const topBtn = document.getElementById('btn-cloud-save');
  const btns = [topBtn, extraBtn].filter(Boolean);
  btns.forEach(b => {
    b.classList.add('saving');
    b.disabled = true;
  });
  if (extraBtn) extraBtn.textContent = 'Guardando...';
  saveLocal();

  const res = await pushRepoBoard(state);
  btns.forEach(b => {
    b.classList.remove('saving');
    b.disabled = false;
  });

  if (res.ok) {
    state.updatedAt = res.updatedAt;
    writeLocalState(state);
    updateSavePill(`Nube ${timeNowStr()}`);
    if (extraBtn) {
      extraBtn.textContent = 'Guardado';
      setTimeout(() => { if (document.body.contains(extraBtn)) extraBtn.textContent = 'Guardar'; }, 1800);
    }
    return;
  }

  if (extraBtn) extraBtn.textContent = 'Guardar';
  if (res.reason === 'NO_TOKEN') {
    openGhModal('Pega tu Token de GitHub para guardar directamente en el repositorio.');
  } else {
    openGhModal(`Error al guardar: ${res.message || 'revisa el token o conexion'}`);
  }
}

document.getElementById('btn-cloud-save').addEventListener('click', () => handleCloudSave());

async function syncFromCloud(force = false) {
  const remoteRaw = await fetchRepoBoard();
  const remote = normalizeState(remoteRaw);
  if (!remote) return false;

  const localTime = Date.parse(state.updatedAt || 0) || 0;
  const remoteTime = Date.parse(remote.updatedAt || 0) || 0;

  if (force || !readLocalState() || remoteTime > localTime) {
    state = remote;
    writeLocalState(state);
    render();
    updateSavePill(`Sincronizado ${timeNowStr()}`);
    return true;
  }
  return false;
}

document.getElementById('btn-cloud-pull').addEventListener('click', async () => {
  closeDrawer();
  pushHistory('Antes de cargar nube');
  await syncFromCloud(true);
});

// ==================== ACCESS PASSWORD ====================
function unlockApp() {
  document.getElementById('lock-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  render();
}

document.getElementById('toggle-pass-vis').addEventListener('click', () => {
  const inp = document.getElementById('lock-input');
  inp.type = inp.type === 'password' ? 'text' : 'password';
});

document.getElementById('lock-form').addEventListener('submit', async e => {
  e.preventDefault();
  const inp = document.getElementById('lock-input');
  const errEl = document.getElementById('lock-error');
  const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
  const val = inp.value;

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verificando...';
  }
  errEl.classList.add('hidden');

  try {
    if (!cachedVault) cachedVault = await loadVaultDescriptor();
    if (!cachedVault) {
      errEl.textContent = 'Boveda no encontrada. Despliega con GitHub Actions.';
      errEl.classList.remove('hidden');
      return;
    }

    const decryptedToken = await decryptVaultToken(cachedVault, val);
    const cfg = getGitHubConfig();
    saveGitHubConfig({ ...cfg, token: decryptedToken });
    try { localStorage.setItem(AUTH_STORAGE_KEY, '1'); } catch (err) {}

    inp.value = '';
    unlockApp();
    await syncFromCloud(false);
  } catch (err) {
    if (err && err.message === 'WEBCRYPTO_UNAVAILABLE') {
      errEl.textContent = 'Se requiere HTTPS o localhost para descifrar la clave.';
    } else {
      errEl.textContent = 'Clave incorrecta.';
    }
    errEl.classList.remove('hidden');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Entrar';
    }
  }
});

document.getElementById('btn-lock-app').addEventListener('click', () => {
  closeDrawer();
  try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
  if (cachedVault) {
    const cfg = getGitHubConfig();
    saveGitHubConfig({ ...cfg, token: '' });
  }
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('lock-screen').classList.remove('hidden');
  document.getElementById('lock-input').focus();
});

// Keyboard Undo/Redo
document.addEventListener('keydown', e => {
  if (fullEditorCardId) return;
  const active = document.activeElement;
  const tag = active ? active.tagName : '';
  const isTyping = ((tag === 'INPUT' || tag === 'TEXTAREA') && !active.readOnly) || Boolean(active && active.isContentEditable);
  if (isTyping) return;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undoState();
  } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
    e.preventDefault();
    redoState();
  }
});


// Recordar si estamos en escritorio o móvil
let lastEditorWide = window.innerWidth >= 900;

window.addEventListener('resize', () => {
  autoGrowAll();

  // Detectar únicamente cambios reales entre móvil y escritorio
  const isNowWide = window.innerWidth >= 900;

  if (isNowWide !== lastEditorWide) {
    lastEditorWide = isNowWide;

    // Reconstruir el editor solamente si cambia el modo de pantalla
    if (fullEditorCardId) {
      if (!isNowWide && fullEditorMode === 'split') {
        fullEditorMode = 'edit';
      }

      renderFullEditor();
    }
  }
});

// ==================== BOOT ====================
function captureTokenFromHash() {
  try {
    const hash = window.location.hash || '';
    const m = /#(?:.*&)?token=([^&]+)/.exec(hash);
    if (m && m[1]) {
      const tok = decodeURIComponent(m[1]).trim();
      if (tok) {
        const cfg = getGitHubConfig();
        saveGitHubConfig({ ...cfg, token: tok });
      }
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch (e) {}
}

async function boot() {
  captureTokenFromHash();
  cachedVault = await loadVaultDescriptor();
  const local = readLocalState();
  if (local) {
    state = local;
    updateSavePill(`Local ${timeNowStr()}`);
  } else {
    const idbRaw = await readIDB();
    if (idbRaw) {
      try {
        const parsed = normalizeState(JSON.parse(idbRaw));
        if (parsed) state = parsed;
      } catch (e) {}
    }
  }

  updateHistoryButtons();

  let isUnlocked = false;
  try { isUnlocked = localStorage.getItem(AUTH_STORAGE_KEY) === '1'; } catch (e) {}
  if (isUnlocked && cachedVault && !getGitHubConfig().token) {
    isUnlocked = false;
  }
  if (isUnlocked) {
    unlockApp();
    await syncFromCloud(false);
  }

  setInterval(() => saveLocal(true), 30000);
  window.addEventListener('beforeunload', () => saveLocal(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveLocal(false);
  });
}

boot();
