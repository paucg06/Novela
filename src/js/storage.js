export const STORAGE_KEY = 'novela_pv_web_boards_v1';
export const BOOK_STORAGE_KEY = 'novela_pv_book_v1';
export const HISTORY_KEY = 'novela_pv_web_history_v1';
export const IDB_NAME = 'NovelaPV_WebDB';
export const IDB_STORE = 'backups';

export const NOTE_COLORS = {
  yellow: { label: 'Amarillo', bg: '#fde047', fold: '#eab308', pin: '#ef4444' },
  blue:   { label: 'Azul',     bg: '#7dd3fc', fold: '#0284c7', pin: '#2563eb' },
  pink:   { label: 'Morado',   bg: '#f0abfc', fold: '#c026d3', pin: '#db2777' },
  green:  { label: 'Verde',    bg: '#86efac', fold: '#16a34a', pin: '#059669' },
  orange: { label: 'Naranja',  bg: '#fdba74', fold: '#ea580c', pin: '#dc2626' },
  coral:  { label: 'Rosa',     bg: '#fda4af', fold: '#e11d48', pin: '#be123c' }
};

export function uid(p = 'x') {
  return p + '_' + Math.random().toString(36).slice(2, 9);
}

export function inferPovFromBody(body) {
  const txt = String(body || '');
  const res = [];
  const re = /\/\*\s*([^*\n]+?)\s*\*\//g;
  let m;
  while ((m = re.exec(txt)) !== null) {
    const head = m[1].trim();
    if (/^williams\b/i.test(head) && !res.includes('W')) res.push('W');
    else if (/^evelyn\b/i.test(head) && !res.includes('E')) res.push('E');
  }
  return res;
}

export function normalizePov(rawPov, fallbackBody = '') {
  if (Array.isArray(rawPov)) {
    const clean = [];
    for (const item of rawPov) {
      if ((item === 'W' || item === 'E') && !clean.includes(item)) {
        clean.push(item);
      }
    }
    return clean;
  }
  return inferPovFromBody(fallbackBody);
}

export function normalizeCard(c) {
  let body = c.body || '';
  let folded = (c.foldedSections && typeof c.foldedSections === 'object') ? { ...c.foldedSections } : {};
  const legacySub = String(c.subtitle || '').trim();

  if (legacySub) {
    const trimmedBody = body.replace(/^\n+/, '');
    body = trimmedBody ? `/* ${legacySub} */\n${trimmedBody}` : `/* ${legacySub} */`;
    const shifted = {};
    Object.keys(folded).forEach(k => {
      const m = /^sec_(\d+)$/.exec(k);
      if (m) shifted[`sec_${Number(m[1]) + 1}`] = folded[k];
      else shifted[k] = folded[k];
    });
    folded = shifted;
  }

  const cardType = c.type === 'chapter' ? 'chapter' : 'note';

  return {
    id: c.id || uid(),
    type: cardType,
    col: c.col,
    color: NOTE_COLORS[c.color] ? c.color : 'yellow',
    pov: cardType === 'chapter' ? [] : normalizePov(c.pov, body),
    title: c.title || '',
    body,
    completed: cardType === 'chapter' ? false : Boolean(c.completed),
    collapsed: Boolean(c.collapsed),
    foldedSections: folded
  };
}

export function normalizeState(rawState) {
  if (!rawState || !Array.isArray(rawState.boards) || !rawState.boards.length) return null;
  const copy = JSON.parse(JSON.stringify(rawState));
  copy.boards.forEach(b => {
    b.columns = (b.columns || []).map(col => ({
      id: col.id,
      title: col.title || '',
      subtitle: col.subtitle || '',
      ...(col.width ? { width: col.width } : {})
    }));
    b.cards = (b.cards || []).map(normalizeCard);
  });
  return copy;
}

function openBackupDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('no-idb'));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function writeIDB(payload, key = STORAGE_KEY) {
  try {
    const db = await openBackupDB();
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(payload, key);
  } catch (e) {}
}

export async function readIDB(key = STORAGE_KEY) {
  try {
    const db = await openBackupDB();
    return await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

export function normalizeBookState(raw) {
  if (!raw || !Array.isArray(raw.chapters)) return null;
  return {
    updatedAt: raw.updatedAt || new Date().toISOString(),
    meta: {
      title: (raw.meta && raw.meta.title) || 'Sin mirar al frente',
      subtitle: (raw.meta && raw.meta.subtitle) || '',
      author: (raw.meta && raw.meta.author) || '',
      dedication: (raw.meta && raw.meta.dedication) || '',
      quote: (raw.meta && raw.meta.quote) || ''
    },
    chapters: raw.chapters.map((ch, idx) => ({
      id: ch.id || `ch_${idx + 1}`,
      num: ch.num || `CAPÍTULO ${idx + 1}`,
      title: ch.title || '',
      blocks: Array.isArray(ch.blocks) ? ch.blocks.map((b, bIdx) => ({
        id: b.id || `b_${idx + 1}_${bIdx + 1}`,
        type: b.type || 'para',
        locked: Boolean(b.locked),
        ...(b.name !== undefined ? { name: b.name } : {}),
        ...(b.text !== undefined ? { text: b.text } : {})
      })) : []
    })),
    annotations: Array.isArray(raw.annotations) ? raw.annotations.map(a => ({
      id: a.id || uid('ann'),
      chapterId: a.chapterId || '',
      chapterTitle: a.chapterTitle || '',
      blockId: a.blockId || '',
      quote: a.quote || '',
      note: a.note || '',
      createdAt: a.createdAt || new Date().toISOString()
    })) : []
  };
}

export function readLocalBook() {
  try {
    const raw = localStorage.getItem(BOOK_STORAGE_KEY);
    if (!raw) return null;
    return normalizeBookState(JSON.parse(raw));
  } catch (e) {
    return null;
  }
}

export function writeLocalBook(bookObj) {
  const serialized = JSON.stringify(bookObj);
  writeIDB(serialized, BOOK_STORAGE_KEY);
  try {
    localStorage.setItem(BOOK_STORAGE_KEY, serialized);
    return true;
  } catch (e) {
    return false;
  }
}

export async function readBookIDB() {
  return readIDB(BOOK_STORAGE_KEY);
}

export function readLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return normalizeState(JSON.parse(raw));
  } catch (e) {
    return null;
  }
}

export function writeLocalState(stateObj) {
  try {
    const serialized = JSON.stringify(stateObj);
    localStorage.setItem(STORAGE_KEY, serialized);
    writeIDB(serialized);
    return true;
  } catch (e) {
    return false;
  }
}

export function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export function saveHistory(stack) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(stack.slice(-25)));
  } catch (e) {}
}
