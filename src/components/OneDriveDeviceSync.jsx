import React, {useRef,useState} from 'react';
import {CapacitorHttp} from '@capacitor/core';
import {deviceMode, getServerUrl} from '../api';
import {createIPadSyncStore, migrateDeviceLibrary, mergeSyncedFolders} from '../deviceLibrary';
import {folioLocal} from '../folioLocal';
import {createOneDriveClient} from '../oneDriveClient.mjs';
import {syncNotes} from '../oneDriveSync.mjs';
import * as snapshot from '../syncSnapshot.mjs';
import NoteSyncConflict from './NoteSyncConflict';

async function desktopEndpoint(action,body) {
  const response=await fetch('/api/device-sync/'+action,{
    method:'POST',
    headers:{'Content-Type':'application/json','X-Folio-Device-Sync':'1'},
    body:JSON.stringify(body)
  });
  const data=await response.json();
  if(!response.ok) throw Error(data.error || '电脑版同步接口不可用');
  return data;
}

function desktopStore() {
  async function read(id) {
    const record=await desktopEndpoint('snapshot',{id});
    if(!record) return null;
    const files=Object.fromEntries(await Promise.all(snapshot.referencedFiles(record.note,record.doc).map(async name=>{
      const response=await fetch('/api/notes/'+encodeURIComponent(id)+'/'+name.split('/').map(encodeURIComponent).join('/'));
      if(!response.ok) throw Error('附件读取失败');
      return [name,await snapshot.encodeBlob(await response.blob())];
    })));
    return snapshot.rehash({id,...record,files});
  }

  return {
    read,rehash:snapshot.rehash,
    listIds:async()=>{
      const response=await fetch('/api/library');
      if(!response.ok) throw Error('文稿库读取失败');
      return (await response.json()).notes.map(note=>note.id);
    },
    getBaseline:id=>localStorage.getItem('folio.sync.baseline.'+id),
    setBaseline:(id,revision)=>localStorage.setItem('folio.sync.baseline.'+id,revision),
    async apply(version,expected) {
      const current=await read(version.id);
      if((current?.hash ?? null)!==expected) throw Error('文稿已更改，请重新同步');
      await desktopEndpoint('apply',{version,expectedNote:current?.note ?? null,expectedDoc:current?.doc ?? null});
      this.setBaseline(version.id,version.revision);
    }
  };
}

export default function OneDriveDeviceSync({visible=true, onClose,onRefresh,canApply}) {
  const ipad=deviceMode();
  const client=useRef(null);
  if(!client.current) client.current=createOneDriveClient(
    ipad ? request=>CapacitorHttp.request({...request,connectTimeout:15000,readTimeout:120000}) :
      request=>desktopEndpoint('request',request), ipad ? folioLocal : undefined
  );
  const [connected,setConnected]=useState(false);
  const [busy,setBusy]=useState(false);
  const [code,setCode]=useState(null);
  const [conflict,setConflict]=useState(null);
  const [message,setMessage]=useState('');
  const [desktopAddress,setDesktopAddress]=useState(()=>getServerUrl());
  const [emptyDevice,setEmptyDevice]=useState(false);
  const [progress,setProgress]=useState(null);

  React.useEffect(()=>{
    let active=true;
    if (ipad) createIPadSyncStore(snapshot).listIds().then(ids=>{
      if(active) setEmptyDevice(!ids.length);
    }).catch(error=>{if(active)setMessage(error.message);});
    return ()=>{active=false;};
  },[ipad]);

  async function migrate(event) {
    event.preventDefault();
    const url=desktopAddress.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(url)) {
      setMessage('请输入电脑版 Folio 的局域网地址');
      return;
    }
    setBusy(true);
    try {
      await migrateDeviceLibrary(url,(done,total)=>setMessage('已迁移 '+done+' / '+total+' 份文稿'));
      const ids=await createIPadSyncStore(snapshot).listIds();
      setEmptyDevice(!ids.length);
      await onRefresh();
      setMessage(ids.length ? '已迁移 '+ids.length+' 份文稿' : '电脑上的文稿库为空');
    } catch(error) {
      setMessage('迁移中断：'+error.message);
    } finally {
      setBusy(false);
    }
  }
  const controller=useRef(null);
  const choose=useRef(null);

  const inFlight=useRef(false);
  const lastAuto=useRef(0);
  const [autoConflict,setAutoConflict]=useState(false);
  const launch=useRef(null);
  launch.current=run;
  React.useEffect(()=>{
    if(!ipad)return;
    const check=()=>{
      if(document.visibilityState!=='visible'||Date.now()-lastAuto.current<60000||!canApply?.())return;
      lastAuto.current=Date.now();
      launch.current?.(true);
    };
    const timer=setTimeout(check,1200);
    document.addEventListener('visibilitychange',check);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',check);};
  },[ipad,canApply]);

  async function run(automatic=false) {
    if(inFlight.current) return;
    inFlight.current=true;
    setBusy(true);
    setMessage('');
    setProgress(null);
    try {
      const restored=await client.current.restore();
      if (!restored && automatic) return;
      if(!restored){
        controller.current=new AbortController();
        await client.current.connect(setCode,controller.current.signal);
        setConnected(true);
        setCode(null);
      }
      setConnected(true);
      const local=ipad?createIPadSyncStore(snapshot):desktopStore();
      if (ipad) {
        const catalog=await client.current.readFolders();
        if(catalog) await mergeSyncedFolders(catalog);
      } else {
        const response=await fetch('/api/library');
        if(!response.ok)throw Error('文件夹清单读取失败');
        await client.current.uploadFolders(await response.json());
      }
      const guardedLocal={...local,apply:async(...args)=>{
        if(ipad && canApply && !canApply())throw Error('文稿正在编辑，请返回文稿库后再同步');
        return local.apply(...args);
      }};
      const syncStamp=async()=>{
        const remote=await client.current.listRevisions();
        const library=await createIPadSyncStore(snapshot).getLibrary();
        const stamp=JSON.stringify([remote.map(item=>item.id).sort(),library.notes.map(note=>[note.id,note.updatedAt,note.subjectId,note.title,note.starred]).sort()]);
        return {remote,stamp};
      };
      const before=automatic ? await syncStamp() : null;
      if(before && before.stamp===localStorage.getItem('folio.sync.completeStamp')){
        await onRefresh();
        return;
      }
      const result=await syncNotes({
        remote:client.current,local:guardedLocal,
        deviceKind:ipad?'ipad':'desktop',
        items:before?.remote,
        onProgress:setProgress,
        conflictChoice:conflict=>new Promise(resolve=>{
          choose.current=resolve;
          setConflict(conflict);
          if (automatic) setAutoConflict(true);
        })
      });
      if(ipad && !result.skipped.length){
        const after=await syncStamp();
        if(!before || JSON.stringify(before.remote.map(item=>item.id).sort())===JSON.stringify(after.remote.map(item=>item.id).sort()))
          localStorage.setItem('folio.sync.completeStamp',after.stamp);
      }
      await onRefresh();

      const ids = ipad ? await createIPadSyncStore(snapshot).listIds() : null;
      if (ids) setEmptyDevice(!ids.length);
      setMessage(result.skipped.length ? result.skipped.length+' 份文稿仍有待处理的版本' :
        ids?.length === 0 ? '此 iPad 和 OneDrive 应用文件夹里都没有文稿。可以从电脑迁移文稿，或先在电脑上运行双向同步。' : '同步完成');
    } catch(error) {
      setMessage(error.message);
      if(error.status===401) setConnected(false);
    } finally {
      controller.current=null;
      inFlight.current=false;
      setAutoConflict(false);
      setBusy(false);
      setCode(null);
    }
  }

  function finishChoice(choice) {
    setConflict(null);
    choose.current?.(choice);
    choose.current=null;
  }

  if(!visible && !autoConflict) return null;
  return <>
    <div className="modal-backdrop">
      <section className="modal-panel" role="dialog" aria-modal={!conflict} aria-label="OneDrive 双向同步">
        <header className="modal-header"><h3>OneDrive 双向同步</h3></header>
        <div className="modal-body">
          {code && <p><a href={code.url} target="_blank" rel="noreferrer">打开 Microsoft 登录页面</a>，输入设备代码 <strong>{code.code}</strong>。</p>}
          {message && <p role="status">{message}</p>}
          {emptyDevice && !busy && (
            <form onSubmit={migrate} style={{display:'grid',gap:8}}>
              <label htmlFor="migration-address">从电脑迁移文稿和文件夹</label>
              <input id="migration-address" className="input" inputMode="url"
                placeholder="http://192.168.0.101:18420" value={desktopAddress}
                onChange={event=>setDesktopAddress(event.target.value)} />
              <button className="btn btn-soft-gray" type="submit">开始迁移</button>
            </form>
          )}
          {busy && !code && !message && <p role="status">{progress ? '正在验证云端文稿 '+progress.done+' / '+progress.total : '正在检查文稿版本…'}</p>}
        </div>
        <div className="modal-footer">
          {code && <button className="btn" onClick={()=>controller.current?.abort()}>取消登录</button>}
          <button className="btn" disabled={busy} onClick={onClose}>关闭</button>
          <button className="btn btn-primary" disabled={busy} onClick={()=>run()}>{connected?'立即同步':'连接并同步'}</button>
        </div>
      </section>
    </div>
    <NoteSyncConflict conflict={conflict} onResolve={finishChoice} onClose={()=>finishChoice(null)}/>
  </>;
}
