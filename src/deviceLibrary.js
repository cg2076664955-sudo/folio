let database;
function openDatabase() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('folio-device-library', 1);
    request.onupgradeneeded = () => {
      for (const name of ['meta', 'docs', 'files']) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(stores, mode, work) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || Error('本地储存已取消'));
    try {
      result = work(Object.fromEntries(stores.map(name => [name, tx.objectStore(name)])));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

async function read(store, key) {
  return (await transaction([store], 'readonly', stores => stores[store].get(key))).result;
}

const emptyLibrary = { notes: [], subjects: [], dividers: [] };
const urls = new Map();
const id = () => crypto.randomUUID();
const notePath = (noteId, file) => '/api/notes/' + encodeURIComponent(noteId) + '/' + file;

function remember(path, blob) {
  if (!blob || urls.has(path)) return;
  urls.set(path, URL.createObjectURL(blob));
}

export function deviceFileUrl(path) {
  return urls.get(path) || 'data:,';
}

async function getRemote(base, path, optional = false) {
  const response = await fetch(base + path, {signal: AbortSignal.timeout(90000)});
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error(path + ' (' + response.status + ')');
  return response;
}

export async function migrateDeviceLibrary(base, progress) {
  const existing = await read('meta', 'library');
  if (existing?.notes.length) throw Error('此设备已有本地文稿');
  const library = await (await getRemote(base, '/api/library')).json();
  const config = await (await getRemote(base, '/api/config')).json();
  for (const [index, note] of library.notes.entries()) {
    progress(index, library.notes.length);
    const doc = await (await getRemote(base, notePath(note.id, 'doc'))).json();
    const assets = new Set((doc.pages || []).flatMap(page => (page.images || []).map(image => image.assetFile)).filter(Boolean));
    const files = [];
    if (note.hasSourcePdf) files.push(['source.pdf', false]);
    files.push(['thumbnail.png', true], ...Array.from(assets, name => ['assets/' + encodeURIComponent(name), false]));
    const blobs = await Promise.all(files.map(async ([file, optional]) => {
      const path = notePath(note.id, file);
      return [path, await (await getRemote(base, path, optional))?.blob()];
    }));
    await transaction(['docs','files'], 'readwrite', stores => {
      stores.docs.put(doc, note.id);
      for (const [key, blob] of blobs) if (blob) stores.files.put(blob, key);
    });
  }
  await transaction(['meta'], 'readwrite', ({meta}) => {
    meta.put(library, 'library');
    meta.put({theme:config.theme, fontFamily:config.fontFamily, fontScale:config.fontScale}, 'config');
  });
  progress(library.notes.length, library.notes.length);
}

async function libraryChange(change) {
  let result;
  await transaction(['meta','docs','files'], 'readwrite', stores => {
    const request = stores.meta.get('library');
    request.onsuccess = () => {
      const library = request.result || structuredClone(emptyLibrary);
      result = change(library, stores);
      stores.meta.put(library, 'library');
    };
  });
  return result;
}

function patchDeviceRecord(group, key, method, body) {
  return libraryChange(library => {
    const records = library[group];
    if (!key) {
      const record = {...body,id:id()};
      records.push(record);
      return record;
    }
    const record = records.find(item => item.id === key);
    if (!record) return null;
    if (method === 'PUT') return Object.assign(record, body, group === 'notes' && body.touch !== false ? {updatedAt:new Date().toISOString()} : {});
    library[group] = records.filter(item => item.id !== key);
    if (group === 'subjects') for (const note of library.notes) if (note.subjectId === key) note.subjectId = null;
    return {ok:true};
  });
}

async function createDeviceNote(body, pdf) {
  return libraryChange((library, stores) => {
    const now = new Date().toISOString();
    const paper = {width:612,height:792,paperType:'lined',paperColor:'#FFFFFF',lineSpacing:28,...body.paperTemplate};
    const note = {
      id:id(), title:body.title || '未命名笔记', subjectId:body.subjectId || null,
      isWhiteboard:paper.paperType === 'dotted', isDocNote:Boolean(paper.docMode),
      hasSourcePdf:Boolean(pdf), pageCount:pdf ? 0 : 1, createdAt:now,updatedAt:now
    };
    const doc = {version:1,docMode:paper.docMode,initializedFromPdf:!pdf,defaultPaper:paper,
      pages:pdf ? [] : [{...paper,id:id(),strokes:[],shapes:[],images:[],textBoxes:[],stickyNotes:[]}]};
    stores.docs.put(doc,note.id);
    if (pdf) stores.files.put(pdf,notePath(note.id,'source.pdf'));
    library.notes.push(note);
    return note;
  });
}

export async function deviceRequest(url, options) {
  const parsed = new URL(url,'https://folio.invalid');
  const [, , group, encoded, file] = parsed.pathname.split('/');
  const key = encoded && decodeURIComponent(encoded);
  const method = options.method || 'GET';
  const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
  if (group === 'library') {
    const library = await read('meta','library') || structuredClone(emptyLibrary);
    await Promise.all(library.notes.map(async note => {
      const path = notePath(note.id,'thumbnail.png');
      if (!urls.has(path)) remember(path, await read('files',path));
    }));
    return library;
  }
  if (group === 'config') {
    const config = await read('meta','config') || {};
    if (method === 'GET') return config;
    const next = {...config,...body};
    await transaction(['meta'],'readwrite',({meta}) => meta.put(next,'config'));
    return next;
  }
  if (group === 'fonts') return [];
  if (group === 'health') return {ok:true};
  if (group === 'onedrive' && method === 'GET') return {};
  if (['subjects','dividers'].includes(group)) return patchDeviceRecord(group,key,method,body);
  if (group !== 'notes') throw Error('这个功能需要连接服务');
  if (!key && method === 'POST') return createDeviceNote(body);
  if (key === 'import-pdf') return createDeviceNote(Object.fromEntries(parsed.searchParams),new Blob([body],{type:'application/pdf'}));
  if (!file && method !== 'GET') return patchDeviceRecord(group,key,method,body);
  if (file === 'doc' && method === 'GET') {
    const doc = await read('docs',key);
    if (!doc) throw Error('找不到本地文稿');
    const files = ['source.pdf',...(doc.pages || []).flatMap(page => (page.images || []).map(image => 'assets/' + encodeURIComponent(image.assetFile)))];
    await Promise.all(files.map(async name => {
      const path = notePath(key,name);
      if (!urls.has(path)) remember(path,await read('files',path));
    }));
    return doc;
  }
  if (file === 'doc' && method === 'PUT') return libraryChange((library, stores) => {
    const note = library.notes.find(item => item.id === key);
    const {offlineBase,...doc} = body;
    stores.docs.put(doc,key);
    if (note) Object.assign(note,{pageCount:doc.pages?.length || 0,updatedAt:new Date().toISOString()});
    return {ok:true,note,doc};
  });
  if (['thumbnail','assets'].includes(file) && method === 'POST') {
    const filename = file === 'thumbnail' ? 'thumbnail.png' : 'assets/' + id() + '.png';
    const path = notePath(key,filename);
    const blob = body?.dataUrl ? await (await fetch(body.dataUrl)).blob() : new Blob([body],{type:options.headers?.['Content-Type']});
    await transaction(['files'],'readwrite',({files}) => files.put(blob,path));
    if (urls.has(path)) URL.revokeObjectURL(urls.get(path));
    urls.delete(path);
    remember(path,blob);
    return {ok:true,assetFile:filename.split('/').pop(),url:deviceFileUrl(path)};
  }
  throw Error('这个功能暂未支持本地模式');
}

export function createIPadSyncStore({rehash, referencedFiles, encodeBlob, decodeBlob}) {
  const pathFor = (id,name) => notePath(id,name.split('/').map(encodeURIComponent).join('/'));
  async function snapshot(noteId) {
    const library = await read('meta','library');
    const note = library?.notes.find(item=>item.id===noteId);
    if (!note) return null;
    const doc = await read('docs',noteId);
    if (!doc) throw Error('找不到文稿数据');
    const files = Object.fromEntries(await Promise.all(referencedFiles(note,doc).map(async name=>{
      const blob=await read('files',pathFor(noteId,name));
      if (!blob) throw Error('缺少附件：'+name);
      return [name,await encodeBlob(blob)];
    })));
    return rehash({id:noteId,note,doc,files});
  }
  return {
    rehash,
    getLibrary:async()=>await read('meta','library') || structuredClone(emptyLibrary),
    listIds:async()=>((await read('meta','library'))?.notes || []).map(note=>note.id),
    read:snapshot,
    getBaseline:id=>read('meta','sync:'+id),
    setBaseline:(id,revision)=>transaction(['meta'],'readwrite',({meta})=>meta.put(revision,'sync:'+id)),
    async apply(version,expected) {
      const current=await snapshot(version.id);
      if ((current?.hash ?? null)!==expected) throw Error('文稿已更改，请重新同步');
      const expectedDoc=JSON.stringify(current?.doc ?? null);
      const expectedNote=JSON.stringify(current?.note ?? null);
      const files=referencedFiles(version.note,version.doc).map(name=>[
        pathFor(version.id,name),decodeBlob(version.files[name])
      ]);
      let applied=false;
      await transaction(['meta','docs','files'],'readwrite',stores=>{
        const docRequest=stores.docs.get(version.id);
        const libraryRequest=stores.meta.get('library');
        libraryRequest.onsuccess=()=>{
          const library=libraryRequest.result || structuredClone(emptyLibrary);
          const note=library.notes.find(item=>item.id===version.id);
          if (JSON.stringify(note ?? null)!==expectedNote || JSON.stringify(docRequest.result ?? null)!==expectedDoc) return;
          library.notes=library.notes.filter(item=>item.id!==version.id);
          library.notes.push({...version.note,id:version.id});
          for (const [key,blob] of files) stores.files.put(blob,key);
          stores.docs.put(version.doc,version.id);
          stores.meta.put(library,'library');
          stores.meta.put(version.revision,'sync:'+version.id);
          applied=true;
        };
      });
      if (!applied) throw Error('文稿已更改，请重新同步');
      for (const name of [...files.map(([path])=>path),pathFor(version.id,'thumbnail.png')]) {
        if (urls.has(name)) URL.revokeObjectURL(urls.get(name));
        urls.delete(name);
      }
    }
  };
}

export async function mergeSyncedFolders(catalog) {
  if (!Array.isArray(catalog?.subjects) || !Array.isArray(catalog?.dividers)) return;
  await libraryChange(library=>{
    for(const field of ['subjects','dividers']){
      const merged=new Map(library[field].map(item=>[item.id,item]));
      for(const item of catalog[field]){
        if(typeof item?.id==='string' && typeof item.name==='string')merged.set(item.id,item);
      }
      library[field]=[...merged.values()];
    }
  });
}
