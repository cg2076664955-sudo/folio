import {deviceRequest, deviceFileUrl} from './deviceLibrary';
export const deviceMode = () => isCapacitor() && localStorage.getItem('folio.deviceMode') === 'on';
export function isCapacitor() {
  return typeof window !== 'undefined' && (window.location?.protocol === 'capacitor:' || Boolean(window.Capacitor?.isNativePlatform?.()));
}

export function getServerUrl() {
  try {
    return (localStorage.getItem('folio.serverUrl') || '').replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setServerUrl(url) {
  try {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem('folio.serverUrl', clean);
    else localStorage.removeItem('folio.serverUrl');
  } catch {
    // ignore storage errors
  }
}

export function apiUrl(path) {
  if (deviceMode() && /^\/api\/notes\/[^/]+\/(?:assets\/|source\.pdf|thumbnail\.png)/.test(path)) return deviceFileUrl(path.split('?')[0]);
  const base = getServerUrl();
  return base ? `${base}${path}` : path;
}

async function requestJson(url, options = {}) {
  if (deviceMode()) return deviceRequest(url, options);
  const controller = !options.signal && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = isCapacitor() ? 8000 : 30000;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(apiUrl(url), {
      ...options,
      signal: options.signal || controller?.signal,
      headers: {
        ...(options.body && typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('连接超时，请确认电脑已启动 Folio 后台服务且处于同一 Wi-Fi');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    throw Object.assign(new Error(data?.error || `请求失败 (${res.status})`),{status:res.status});
  }
  return data;
}

export const api = {
  driveStatus:()=>requestJson('/api/onedrive/status'),
  health: () => requestJson('/api/health'),
  getFonts: () => requestJson('/api/fonts'),
  getConfig: () => requestJson('/api/config'),
  updateConfig: (patch) =>
    requestJson('/api/config', { method: 'PUT', body: JSON.stringify(patch) }),

  pickFolder: () => requestJson('/api/pick-folder', { method: 'POST' }),
  previewOneDrive: (folderPath) =>
    requestJson(`/api/onedrive/preview?path=${encodeURIComponent(folderPath || '')}`),
  syncOneDrive: (folderPath, updateMode = 'preserve_annotations') =>
    requestJson('/api/onedrive/sync', {
      method: 'POST',
      body: JSON.stringify({ path: folderPath, updateMode }),
    }),

  getLibrary: () => requestJson('/api/library'),

  createDivider: (name) =>
    requestJson('/api/dividers', { method: 'POST', body: JSON.stringify({ name }) }),
  updateDivider: (id, patch) =>
    requestJson(`/api/dividers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteDivider: (id) =>
    requestJson(`/api/dividers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createSubject: (payload) =>
    requestJson('/api/subjects', { method: 'POST', body: JSON.stringify(payload) }),
  updateSubject: (id, patch) =>
    requestJson(`/api/subjects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteSubject: (id) =>
    requestJson(`/api/subjects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createNote: (payload) =>
    requestJson('/api/notes', { method: 'POST', body: JSON.stringify(payload) }),
  updateNote: (id, patch) =>
    requestJson(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteNote: (id) =>
    requestJson(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  duplicateNote: (id) =>
    requestJson(`/api/notes/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),

  importLocalPdf: async (file, subjectId = null) => {
    const qs = new URLSearchParams({ title: file.name });
    if (subjectId) qs.set('subjectId', subjectId);
    const buf = await file.arrayBuffer();
    return requestJson(`/api/notes/import-pdf?${qs.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: buf,
    });
  },

  getDoc: (noteId) => requestJson(`/api/notes/${encodeURIComponent(noteId)}/doc`),
  saveDoc: (noteId, doc, offlineBase) =>
    requestJson(`/api/notes/${encodeURIComponent(noteId)}/doc`, {
      method: 'PUT',
      body: JSON.stringify({...doc, offlineBase}),
    }),

  uploadAssetDataUrl: (noteId, dataUrl) =>
    requestJson(`/api/notes/${encodeURIComponent(noteId)}/assets`, {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),
  uploadAssetFile: async (noteId, file) => {
    const buf = await file.arrayBuffer();
    return requestJson(`/api/notes/${encodeURIComponent(noteId)}/assets`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'image/png' },
      body: buf,
    });
  },
  getAssetUrl: (noteId, assetFile) =>
    apiUrl(`/api/notes/${encodeURIComponent(noteId)}/assets/${encodeURIComponent(assetFile)}`),

  uploadThumbnail: (noteId, dataUrl) =>
    requestJson(`/api/notes/${encodeURIComponent(noteId)}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    }),
  getThumbnailUrl: (noteId, v) =>
    apiUrl(`/api/notes/${encodeURIComponent(noteId)}/thumbnail.png${v ? `?v=${encodeURIComponent(v)}` : ''}`),
  getSourcePdfUrl: (noteId, v) =>
    apiUrl(`/api/notes/${encodeURIComponent(noteId)}/source.pdf${v ? `?v=${encodeURIComponent(v)}` : ''}`),
};


