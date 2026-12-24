import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const validId = value => typeof value === 'string' && /^[a-z0-9_-]{1,120}$/i.test(value);
const safeFile = name => name === 'source.pdf' || /^assets\/[a-z0-9_.-]+$/i.test(name) && !name.endsWith('/..') && !name.endsWith('/.');
const endpoint = 'login.microsoftonline.com';
function fail(message,status=400){throw Object.assign(Error(message),{status});}

export async function handleDeviceSync(req,res,url,context) {
  const {getLibrary,getNoteDir,readRawBody,writeJsonAtomic,libraryPath,sendJson}=context;
  if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      req.headers.origin !== 'http://' + req.headers.host ||
      req.headers['x-folio-device-sync'] !== '1') fail('同步接口只供本机 Folio 使用',403);
  const raw = req.method === 'POST' ? await readRawBody(req,105 * 1024 * 1024) : null;
  const body = raw ? JSON.parse(raw.toString('utf8')) : null;
  if (url.pathname.endsWith('/request') && req.method==='POST') {
    const target=new URL(body.url);
    const method=body.method;
    if (target.protocol!=='https:' || target.username || target.password || target.port) fail('同步地址无效');
    const oauth=target.hostname===endpoint &&
      /^\/consumers\/oauth2\/v2\.0\/(devicecode|token)$/.test(target.pathname) && method==='POST';
    const graph=target.hostname==='graph.microsoft.com' &&
      target.pathname.startsWith('/v1.0/me/drive/') && ['GET','PUT'].includes(method);
    const download=method==='GET' && (target.hostname.endsWith('.sharepoint.com') ||
      target.hostname.endsWith('.1drv.com') || target.hostname==='api.onedrive.com');
    if (!(oauth||graph||download)) fail('同步地址不在允许范围内');
    const headers={};
    if(graph && /^Bearer [^\s]+$/.test(body.headers?.Authorization || '')) headers.Authorization=body.headers.Authorization;
    if(oauth || method==='PUT') headers['Content-Type']=oauth?'application/x-www-form-urlencoded':'application/json';
    const reply=await fetch(target,{method,headers,body:method==='GET'?undefined:body.data,redirect:'error',
      signal:AbortSignal.timeout(120000)});
    const rawReply=await reply.text();
    let data;
    try { data=JSON.parse(rawReply); } catch { data=rawReply.slice(0,2000); }
    return sendJson(res,200,{status:reply.status,data});
  }
  if (url.pathname.endsWith('/apply') && req.method==='POST') {
    const {version,expectedNote,expectedDoc}=body;
    if(!validId(version?.id)|| version.note?.id!==version.id || !Array.isArray(version.doc?.pages)) fail('文稿数据无效');
    const library=await getLibrary();
    const current=library.notes.find(note=>note.id===version.id);
    const live=getNoteDir(version.id);
    const doc=current ? JSON.parse(await fs.readFile(path.join(live,'doc.json'),'utf8')) : null;
    if(JSON.stringify(current ?? null)!==JSON.stringify(expectedNote ?? null) ||
       JSON.stringify(doc)!==JSON.stringify(expectedDoc ?? null)) fail('文稿已更改，请重新同步',409);
    const staged=live+'.sync-'+crypto.randomUUID();
    const backup=live+'.previous-'+crypto.randomUUID();
    let movedPrevious=false;
    let installed=false;
    try {
      await fs.mkdir(path.join(staged,'assets'),{recursive:true});
      for(const [name,data] of Object.entries(version.files||{})){
        if(!safeFile(name)) fail('附件名称无效');
        const encoded=/^data:[\w.+/-]+;base64,([A-Za-z0-9+/]*={0,2})$/.exec(data);
        if(!encoded) fail('附件格式无效');
        await fs.writeFile(path.join(staged,name),Buffer.from(encoded[1],'base64'));
      }
      const {offlineVersion,offlineBase,...document}=version.doc;
      await writeJsonAtomic(path.join(staged,'doc.json'),document);
      if(current){await fs.rename(live,backup);movedPrevious=true;}
      await fs.rename(staged,live);
      installed=true;
      const syncedNote={...version.note,id:version.id};
      // The existing OneDrive PDF importer must not replace a peer's source.
      if(!current && syncedNote.importedFrom==='onedrive') syncedNote.isSyncCopy=true;
      library.notes=library.notes.filter(note=>note.id!==version.id);
      library.notes.push(syncedNote);
      await writeJsonAtomic(libraryPath,library);
    } catch(error) {
      if(installed) await fs.rename(live,staged);
      if(movedPrevious) await fs.rename(backup,live);
      throw error;
    } finally {
      // Old data is intentionally retained on success for local recovery.
    }
    return sendJson(res,200,{ok:true});
  }
  if(url.pathname.endsWith('/snapshot') && req.method==='POST'){
    const id=body.id;
    if(!validId(id)) fail('文稿 ID 无效');
    const library=await getLibrary();
    const note=library.notes.find(item=>item.id===id);
    if(!note) return sendJson(res,200,null);
    const doc=JSON.parse(await fs.readFile(path.join(getNoteDir(id),'doc.json'),'utf8'));
    return sendJson(res,200,{note,doc});
  }
  fail('同步接口不存在',404);
}
