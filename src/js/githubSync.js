export const DEFAULT_REPO_OWNER = 'paucg06';
export const DEFAULT_REPO_NAME = 'Novela';
export const DEFAULT_FILE_PATH = 'data/pizarra.json';
export const DEFAULT_BOOK_FILE_PATH = 'data/libro.json';
// Si el repositorio es privado, puedes pegar aqui tu token por defecto.
// En repositorios publicos GitHub bloquea y revoca tokens subidos al codigo: en ese caso pegalo una vez en la app o via #token=TU_TOKEN.
export const DEFAULT_GITHUB_TOKEN = '';

const GH_CFG_KEY = 'novela_pv_gh_config_v1';

export function getGitHubConfig() {
  try {
    const raw = localStorage.getItem(GH_CFG_KEY);
    if (!raw) {
      return { owner: DEFAULT_REPO_OWNER, repo: DEFAULT_REPO_NAME, branch: 'main', token: DEFAULT_GITHUB_TOKEN };
    }
    const parsed = JSON.parse(raw);
    return {
      owner: parsed.owner || DEFAULT_REPO_OWNER,
      repo: parsed.repo || DEFAULT_REPO_NAME,
      branch: parsed.branch || 'main',
      token: parsed.token || DEFAULT_GITHUB_TOKEN
    };
  } catch (e) {
    return { owner: DEFAULT_REPO_OWNER, repo: DEFAULT_REPO_NAME, branch: 'main', token: DEFAULT_GITHUB_TOKEN };
  }
}

export function saveGitHubConfig(cfg) {
  try {
    localStorage.setItem(GH_CFG_KEY, JSON.stringify(cfg));
  } catch (e) {}
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64Utf8(b64) {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export async function fetchRepoFile(filePath = DEFAULT_FILE_PATH) {
  const cfg = getGitHubConfig();
  if (cfg.token) {
    try {
      const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${filePath}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`;
      const res = await fetch(apiUrl, {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: 'application/vnd.github+json'
        }
      });
      if (res.ok) {
        const data = await res.json();
        return JSON.parse(fromBase64Utf8(data.content));
      }
    } catch (e) {}
  }

  try {
    const res = await fetch(`./${filePath}?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) return await res.json();
  } catch (e) {}
  return null;
}

export async function pushRepoFile(filePath, dataObj, commitMessage = 'Actualizacion desde app web') {
  const cfg = getGitHubConfig();
  if (!cfg.token) {
    return { ok: false, reason: 'NO_TOKEN' };
  }

  const endpoint = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${filePath}`;
  const headers = {
    Authorization: `Bearer ${cfg.token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };

  let currentSha = null;
  try {
    const getRes = await fetch(`${endpoint}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`, { cache: 'no-store', headers });
    if (getRes.ok) {
      const meta = await getRes.json();
      currentSha = meta.sha || null;
    }
  } catch (e) {}

  const payload = {
    ...dataObj,
    updatedAt: new Date().toISOString()
  };

  const body = {
    message: commitMessage,
    content: toBase64Utf8(JSON.stringify(payload, null, 2)),
    branch: cfg.branch
  };
  if (currentSha) body.sha = currentSha;

  const putRes = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body)
  });

  if (!putRes.ok) {
    let errMsg = `HTTP ${putRes.status}`;
    try {
      const errJson = await putRes.json();
      if (errJson.message) errMsg = errJson.message;
    } catch (e) {}
    return { ok: false, reason: 'API_ERROR', message: errMsg };
  }

  return { ok: true, updatedAt: payload.updatedAt };
}

export async function fetchRepoBoard() {
  return fetchRepoFile(DEFAULT_FILE_PATH);
}

export async function pushRepoBoard(stateObj) {
  return pushRepoFile(DEFAULT_FILE_PATH, stateObj, 'Actualizacion pizarra desde app web');
}

export async function fetchRepoBook() {
  return fetchRepoFile(DEFAULT_BOOK_FILE_PATH);
}

export async function pushRepoBook(bookObj) {
  return pushRepoFile(DEFAULT_BOOK_FILE_PATH, bookObj, 'Actualizacion libro y anotaciones desde app web');
}
