const cacheName = 'folio-offline-v1';
const key = id => '/offline-store/'+encodeURIComponent(id);
const pathFor = (id, suffix) => '/api/notes/'+encodeURIComponent(id)+'/'+suffix;
const disabled = () => location.hostname !== 'localhost' && location.hostname !== '127.0.0.1';
async function openStore() {
  if (disabled() || !window.caches) return null;
  return caches.open(cacheName);
}

export async function downloadNote(api, note, workerUrl) {
  if (disabled() || !navigator.serviceWorker) throw Error('请从电脑本地 Folio 窗口下载');
  await navigator.serviceWorker.register('/folio-offline.js');
  await navigator.serviceWorker.ready;
  const cache = await openStore();
  if((await getOfflineDraft(note.id))?.doc)throw Error('请先同步离线批注，再更新下载');
  const html = await fetch('/').then(r => {
    if (!r.ok) throw Error('应用下载失败');
    return r.text();
  });
  const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(m => m[1]);
  const doc = await api.getDoc(note.id);
  if (doc.pdfNeedsPageReconcile || (note.hasSourcePdf && !doc.initializedFromPdf)) throw Error('请等待文稿初始化后再下载');
  const media = (doc.pages || []).flatMap(p => p.images || [])
    .map(image => pathFor(note.id,'assets/'+encodeURIComponent(image.assetFile)));
  const pdf = note.hasSourcePdf ? [pathFor(note.id,'source.pdf'), workerUrl] : [];
  await cache.addAll([...new Set([...assets,...pdf,...media])]);
  await cache.addAll(['/api/library','/api/config',pathFor(note.id,'doc')]);
  await cache.put('/',new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}}));
  if (!(await cache.match(key(note.id)))) await cache.put(key(note.id),Response.json({}));
}

export async function getOfflineDraft(id) {
  try {
    const cache = await openStore();
    return await (await cache?.match(key(id)))?.json();
  } catch { return null; }
}

export async function storeOfflineDraft(id, doc) {
  const cache = await openStore();
  const state = await getOfflineDraft(id);
  if (!state || !doc.offlineVersion) return false;
  await cache.put(key(id),Response.json({doc}));
  return true;
}

export async function clearOfflineDraft(id) {
  const cache = await openStore();
  if (await cache?.match(key(id))) await cache.put(key(id),Response.json({}));
}

export async function cacheNoteDoc(id,doc) {
  try {
    const cache=await openStore();
    if (await cache?.match(key(id))) await cache.put(pathFor(id,'doc'),Response.json(doc));
  } catch {}
}

